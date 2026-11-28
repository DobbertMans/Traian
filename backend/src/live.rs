//! Live acquisition → DSP → `/ws/live` engine for `--source grove|mic`.
//!
//! Acquisition runs on dedicated OS threads (blocking serial / audio callbacks); every output is
//! serialised into a frozen-contract `WsEnvelope` and fanned out on the shared broadcast channel.
//! Only 512-bin spectra and metadata are published — raw samples never leave this process
//! (Guardrail 5).

use std::io::Write;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use orbweaver_contracts::{
    AudioSource, Provenance, SpectrumFrame, WsEnvelope, WsMessageType, FFT_SIZE, F_MAX_HZ,
    SAMPLE_RATE_HZ,
};
use serde::Serialize;
use tokio::sync::broadcast;

use crate::dsp::{self, CalibrationEvent, ClipRule, DspEngine};
use crate::env;
use crate::serial::{self, BoardFrame, HelloFrame, SeqTracker, StatusFrame};
use crate::time::now_rfc3339;

/// Node id of the physical demo kit in the illustrative network (`contracts/fixtures/nodes.json`).
pub const LIVE_NODE_ID: &str = "N07";
/// Auto-calibration on start-up and default button calibration window.
pub const DEFAULT_CALIBRATION_S: u8 = 5;
const ENV_EMIT_INTERVAL: Duration = Duration::from_secs(1);
const RECONNECT_DELAY: Duration = Duration::from_secs(1);

/// State shared between acquisition threads, REST handlers and WebSocket sessions.
#[derive(Debug)]
pub struct LiveShared {
    pub source: AudioSource,
    seq: AtomicU64,
    calibrate_request_s: AtomicU8,
    calibrating: AtomicBool,
    link_up: AtomicBool,
    started: Instant,
}

impl LiveShared {
    pub fn new(source: AudioSource) -> Self {
        Self {
            source,
            // Mock replay fixtures use small seq numbers; keep live/injected seqs clear of them.
            seq: AtomicU64::new(if source == AudioSource::Mock {
                10_000
            } else {
                1
            }),
            calibrate_request_s: AtomicU8::new(0),
            calibrating: AtomicBool::new(false),
            link_up: AtomicBool::new(false),
            started: Instant::now(),
        }
    }

    pub fn next_seq(&self) -> u64 {
        self.seq.fetch_add(1, Ordering::Relaxed)
    }

    pub fn request_calibration(&self, seconds: u8) {
        self.calibrate_request_s.store(seconds, Ordering::Relaxed);
    }

    fn take_calibration_request(&self) -> Option<u8> {
        match self.calibrate_request_s.swap(0, Ordering::Relaxed) {
            0 => None,
            s => Some(s),
        }
    }

    pub fn is_calibrating(&self) -> bool {
        self.calibrating.load(Ordering::Relaxed)
    }

    pub(crate) fn set_link_up(&self, up: bool) {
        self.link_up.store(up, Ordering::Relaxed);
    }

    pub fn is_link_up(&self) -> bool {
        self.link_up.load(Ordering::Relaxed)
    }

    pub fn uptime_s(&self) -> u64 {
        self.started.elapsed().as_secs()
    }
}

/// `system` envelope payload (`SystemPayload` in `contracts/ts/index.ts`).
#[derive(Debug, Serialize)]
pub struct SystemPayload {
    pub source: AudioSource,
    pub calibrating: bool,
    pub uptime_s: u64,
}

/// Serialise any payload into a validated `WsEnvelope` JSON line.
pub fn envelope_line<T: Serialize>(
    shared: &LiveShared,
    msg_type: WsMessageType,
    provenance: Provenance,
    payload: &T,
    ui_label: Option<String>,
) -> Option<String> {
    let env = WsEnvelope {
        v: 1,
        msg_type,
        seq: shared.next_seq(),
        ts: now_rfc3339(),
        provenance,
        payload: serde_json::to_value(payload).ok()?,
        ui_label,
    };
    if let Err(err) = env.validate() {
        tracing::error!(%err, "refusing to publish invalid envelope");
        return None;
    }
    serde_json::to_string(&env).ok()
}

pub fn system_line(shared: &LiveShared) -> Option<String> {
    let payload = SystemPayload {
        source: shared.source,
        calibrating: shared.is_calibrating(),
        uptime_s: shared.uptime_s(),
    };
    let provenance = if shared.source == AudioSource::Mock {
        Provenance::Hypothetical
    } else {
        Provenance::Observed
    };
    envelope_line(shared, WsMessageType::System, provenance, &payload, None)
}

/// Honesty label for live spectra by source (Annex B7).
pub fn spectrum_label(source: AudioSource) -> &'static str {
    match source {
        AudioSource::Grove => "Microfon analogic ieftin (LM358); în producție: MEMS I2S",
        AudioSource::Mic => "Analiza audio: microfonul laptopului (prototip)",
        AudioSource::Mock => "MOD SIMULARE – fără hardware",
    }
}

/// Source-agnostic live pipeline: samples / kit status in, envelopes out.
pub struct LivePipeline {
    dsp: DspEngine,
    source: AudioSource,
    shared: Arc<LiveShared>,
    tx: broadcast::Sender<String>,
    board: Option<Box<dyn Write + Send>>,
    last_button: bool,
    last_env_emit: Option<Instant>,
    seq_tracker: SeqTracker,
    samples: Vec<f32>,
}

impl LivePipeline {
    pub fn new(
        source: AudioSource,
        clip_rule: ClipRule,
        shared: Arc<LiveShared>,
        tx: broadcast::Sender<String>,
    ) -> Self {
        let mut dsp = DspEngine::new(clip_rule);
        dsp.start_calibration(f32::from(DEFAULT_CALIBRATION_S));
        Self {
            dsp,
            source,
            shared,
            tx,
            board: None,
            last_button: false,
            last_env_emit: None,
            seq_tracker: SeqTracker::default(),
            samples: Vec::with_capacity(serial::AUDIO_SAMPLES_PER_FRAME),
        }
    }

    /// AUDIO frames dropped on the serial link so far (seq gaps).
    pub fn dropped_audio_frames(&self) -> u64 {
        self.seq_tracker.dropped
    }

    /// Forget the last AUDIO seq (new serial session after reconnect).
    pub fn reset_seq(&mut self) {
        let dropped = self.seq_tracker.dropped;
        self.seq_tracker = SeqTracker::default();
        self.seq_tracker.dropped = dropped;
    }

    /// Dispatch one decoded board → host frame (`contracts/serial_protocol.md` §3).
    pub fn on_board_frame(&mut self, frame: BoardFrame) {
        match frame {
            BoardFrame::Audio(audio) => {
                let gap = self.seq_tracker.observe(audio.seq);
                if gap > 0 {
                    tracing::debug!(
                        gap,
                        total = self.seq_tracker.dropped,
                        "AUDIO frames dropped"
                    );
                }
                let mut samples = std::mem::take(&mut self.samples);
                samples.clear();
                samples.extend(audio.samples.iter().map(|&s| dsp::grove_sample_to_f32(s)));
                self.on_samples(&samples);
                self.samples = samples;
            }
            BoardFrame::Status(status) => self.on_status(&status),
            BoardFrame::Hello(hello) => self.on_hello(&hello),
            BoardFrame::Unknown(raw) => {
                tracing::debug!(
                    frame_type = raw.frame_type,
                    len = raw.payload.len(),
                    "unknown frame"
                );
            }
        }
    }

    pub fn dsp(&self) -> &DspEngine {
        &self.dsp
    }

    /// Attach (or detach) the host → board writer used for `0x10 ALERT` / `0x11 PING`.
    pub fn set_board(&mut self, board: Option<Box<dyn Write + Send>>) {
        self.board = board;
        self.write_board(&serial::encode_ping());
        let (level, text) = self.board_state_text();
        self.write_board(&serial::encode_alert(level, text));
    }

    /// OLED status line while the tier engine (Gate 2) is not wired: always level 0 (CLEAR).
    fn board_state_text(&self) -> (u8, &'static str) {
        if self.dsp.is_calibrating() {
            (0, "CALIBRARE ZGOMOT")
        } else {
            (0, "ASCULTARE")
        }
    }

    fn write_board(&mut self, bytes: &[u8]) {
        if let Some(board) = self.board.as_mut() {
            if let Err(err) = board.write_all(bytes).and_then(|()| board.flush()) {
                tracing::warn!(%err, "failed writing frame to board");
                self.board = None;
            }
        }
    }

    fn publish(&self, line: Option<String>) {
        if let Some(line) = line {
            // No subscribers is fine (no browser connected yet).
            let _ = self.tx.send(line);
        }
    }

    /// Feed normalised 8 kHz samples.
    pub fn on_samples(&mut self, samples: &[f32]) {
        if let Some(seconds) = self.shared.take_calibration_request() {
            tracing::info!(seconds, "noise-floor calibration requested");
            self.dsp.start_calibration(f32::from(seconds));
        }
        for out in self.dsp.push_samples(samples) {
            let frame = SpectrumFrame {
                node_id: LIVE_NODE_ID.to_string(),
                source: self.source,
                sample_rate_hz: SAMPLE_RATE_HZ,
                fft_size: FFT_SIZE,
                f_max_hz: F_MAX_HZ,
                magnitudes_db: out.magnitudes_db,
                noise_floor_db: out.noise_floor_db,
                threshold_db: out.threshold_db,
                k: out.k,
                clipped: out.clipped,
                provenance: Provenance::Observed,
                ui_label: Some(spectrum_label(self.source).to_string()),
            };
            if let Err(err) = frame.validate() {
                tracing::error!(%err, "invalid spectrum frame dropped");
                continue;
            }
            let line = envelope_line(
                &self.shared,
                WsMessageType::SpectrumFrame,
                Provenance::Observed,
                &frame,
                frame.ui_label.clone(),
            );
            self.publish(line);
        }
        self.handle_calibration_events();
    }

    fn handle_calibration_events(&mut self) {
        for event in self.dsp.take_events() {
            let calibrating = event == CalibrationEvent::Started;
            self.shared
                .calibrating
                .store(calibrating, Ordering::Relaxed);
            tracing::info!(?event, "noise-floor calibration");
            let (level, text) = self.board_state_text();
            self.write_board(&serial::encode_alert(level, text));
            self.publish(system_line(&self.shared));
        }
    }

    /// Kit `0x02 STATUS` (10 Hz): button → calibrate, pot → k, env sensors → `env_reading`.
    pub fn on_status(&mut self, status: &StatusFrame) {
        if status.button && !self.last_button {
            self.shared.request_calibration(DEFAULT_CALIBRATION_S);
        }
        self.last_button = status.button;
        self.dsp.set_k(dsp::pot_to_k(status.pot));

        let due = self
            .last_env_emit
            .is_none_or(|t| t.elapsed() >= ENV_EMIT_INTERVAL);
        if due {
            self.last_env_emit = Some(Instant::now());
            let pressure_hpa =
                (status.pressure_pa > 0).then(|| f64::from(status.pressure_pa) / 100.0);
            let reading = env::env_reading(
                f64::from(status.temp_c_x10) / 10.0,
                f64::from(status.rh_x10) / 10.0,
                pressure_hpa,
                self.dsp.band_floor_delta_db().map(f64::from),
            );
            let line = envelope_line(
                &self.shared,
                WsMessageType::EnvReading,
                Provenance::Modeled,
                &reading,
                reading.ui_label.clone(),
            );
            self.publish(line);
        }
    }

    pub fn on_hello(&mut self, hello: &HelloFrame) {
        tracing::info!(
            fw = format!("{}.{}.{}", hello.fw_major, hello.fw_minor, hello.fw_patch),
            kit_rev = hello.kit_rev,
            "Grove board HELLO"
        );
    }
}

/// 1 Hz `system` heartbeat for live sources.
pub fn spawn_system_ticker(shared: Arc<LiveShared>, tx: broadcast::Sender<String>) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(1));
        loop {
            interval.tick().await;
            if let Some(line) = system_line(&shared) {
                let _ = tx.send(line);
            }
        }
    });
}

/// Pick the most likely Grove (CP2102N) port when `--port` is not given.
pub fn autodetect_grove_port() -> Option<String> {
    let ports = serialport::available_ports().ok()?;
    let score = |name: &str| -> u8 {
        let n = name.to_ascii_lowercase();
        let usb = [
            "usbserial",
            "slab_usbtouart",
            "ttyusb",
            "ttyacm",
            "usbmodem",
        ]
        .iter()
        .any(|p| n.contains(p));
        match (usb, n.starts_with("/dev/cu.")) {
            (true, true) => 3,
            (true, false) if !n.starts_with("/dev/tty.") => 2,
            (true, false) => 1,
            _ => 0,
        }
    };
    ports
        .into_iter()
        .map(|p| (score(&p.port_name), p.port_name))
        .filter(|(s, _)| *s > 0)
        .max_by_key(|(s, _)| *s)
        .map(|(_, name)| name)
}

/// Spawn the Grove serial reader thread. Reconnects automatically after USB unplug.
pub fn spawn_grove(
    port: Option<String>,
    shared: Arc<LiveShared>,
    tx: broadcast::Sender<String>,
) -> std::thread::JoinHandle<()> {
    std::thread::Builder::new()
        .name("grove-serial".to_string())
        .spawn(move || {
            let mut pipeline = LivePipeline::new(
                AudioSource::Grove,
                ClipRule::GroveUpperRail,
                shared.clone(),
                tx,
            );
            let mut warned = false;
            loop {
                let Some(path) = port.clone().or_else(autodetect_grove_port) else {
                    if !warned {
                        tracing::warn!("no Grove serial port found; pass --port; retrying");
                        warned = true;
                    }
                    std::thread::sleep(RECONNECT_DELAY);
                    continue;
                };
                let mut handle = match serial::open_port(&path) {
                    Ok(h) => h,
                    Err(err) => {
                        if !warned {
                            tracing::warn!(%path, %err, "cannot open Grove serial port; retrying");
                            warned = true;
                        }
                        std::thread::sleep(RECONNECT_DELAY);
                        continue;
                    }
                };
                warned = false;
                tracing::info!(%path, baud = orbweaver_contracts::SERIAL_BAUD, "Grove serial link up");
                shared.set_link_up(true);
                let writer = handle
                    .try_clone()
                    .ok()
                    .map(|w| Box::new(w) as Box<dyn Write + Send>);
                pipeline.set_board(writer);

                pipeline.reset_seq();
                let result = serial::read_loop(&mut handle, |frame| {
                    pipeline.on_board_frame(frame);
                    true
                });
                shared.set_link_up(false);
                pipeline.set_board(None);
                if let Err(err) = result {
                    tracing::warn!(%path, %err, "Grove serial link lost; reconnecting");
                }
                std::thread::sleep(RECONNECT_DELAY);
            }
        })
        .expect("failed to spawn grove-serial thread")
}

#[cfg(test)]
mod tests {
    use super::*;
    use orbweaver_contracts::EnvReading;

    fn status(button: bool, pot: u16) -> StatusFrame {
        StatusFrame {
            button,
            pot,
            light: 600,
            accel_x_mg: 0,
            accel_y_mg: 0,
            accel_z_mg: 1000,
            temp_c_x10: 64,
            rh_x10: 810,
            pressure_pa: 101_620,
            flags: 0,
        }
    }

    #[test]
    fn pipeline_emits_valid_spectrum_and_env_envelopes() {
        let shared = Arc::new(LiveShared::new(AudioSource::Grove));
        let (tx, mut rx) = broadcast::channel(256);
        let mut p = LivePipeline::new(
            AudioSource::Grove,
            ClipRule::GroveUpperRail,
            shared.clone(),
            tx,
        );

        p.on_status(&status(false, 1023));
        let samples: Vec<f32> = (0..dsp::HOP * 3)
            .map(|i| 0.3 * (2.0 * std::f32::consts::PI * 440.0 * i as f32 / 8000.0).sin())
            .collect();
        p.on_samples(&samples);

        let mut kinds = Vec::new();
        while let Ok(line) = rx.try_recv() {
            let env: WsEnvelope = serde_json::from_str(&line).unwrap();
            env.validate().unwrap();
            match env.msg_type {
                WsMessageType::SpectrumFrame => {
                    let f: SpectrumFrame = serde_json::from_value(env.payload).unwrap();
                    f.validate().unwrap();
                    assert_eq!(f.node_id, LIVE_NODE_ID);
                    assert_eq!(f.provenance, Provenance::Observed);
                    assert_eq!(f.k, 8.0);
                    assert!(!line.contains("raw_audio"));
                }
                WsMessageType::EnvReading => {
                    let r: EnvReading = serde_json::from_value(env.payload).unwrap();
                    assert_eq!(r.provenance, Provenance::Modeled);
                    assert!((r.temp_c - 6.4).abs() < 1e-9);
                    assert_eq!(r.pressure_hpa, Some(1016.2));
                }
                WsMessageType::System => {}
                other => panic!("unexpected {other:?}"),
            }
            kinds.push(env.msg_type);
        }
        assert_eq!(
            kinds
                .iter()
                .filter(|k| **k == WsMessageType::SpectrumFrame)
                .count(),
            2
        );
        assert!(kinds.contains(&WsMessageType::EnvReading));
        assert!(shared.is_calibrating());
    }

    #[test]
    fn button_rising_edge_and_rest_request_restart_calibration() {
        let shared = Arc::new(LiveShared::new(AudioSource::Grove));
        let (tx, _rx) = broadcast::channel(256);
        let mut p = LivePipeline::new(
            AudioSource::Grove,
            ClipRule::GroveUpperRail,
            shared.clone(),
            tx,
        );
        // Finish start-up calibration.
        p.on_samples(&vec![0.0; (6.0 * 8000.0) as usize]);
        assert!(!shared.is_calibrating());

        p.on_status(&status(true, 0));
        p.on_status(&status(true, 0)); // held: no second request
        p.on_samples(&vec![0.0; dsp::HOP]);
        assert!(shared.is_calibrating());
        assert!(p.dsp().is_calibrating());

        p.on_samples(&vec![0.0; (6.0 * 8000.0) as usize]);
        assert!(!shared.is_calibrating());
        shared.request_calibration(10);
        p.on_samples(&vec![0.0; dsp::HOP]);
        assert!(shared.is_calibrating());
    }

    #[test]
    fn board_receives_ping_and_ascii_alert_frames() {
        #[derive(Clone, Default)]
        struct Sink(Arc<std::sync::Mutex<Vec<u8>>>);
        impl Write for Sink {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                self.0.lock().unwrap().extend_from_slice(buf);
                Ok(buf.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let shared = Arc::new(LiveShared::new(AudioSource::Grove));
        let (tx, _rx) = broadcast::channel(16);
        let mut p = LivePipeline::new(AudioSource::Grove, ClipRule::GroveUpperRail, shared, tx);
        let sink = Sink::default();
        p.set_board(Some(Box::new(sink.clone())));
        let bytes = sink.0.lock().unwrap().clone();
        let frames = serial::FrameParser::new().push_slice(&bytes);
        assert_eq!(frames[0].frame_type, serial::TYPE_PING);
        assert_eq!(frames[1].frame_type, serial::TYPE_ALERT);
        assert_eq!(&frames[1].payload[1..], b"CALIBRARE ZGOMOT");
    }

    #[test]
    fn autodetect_prefers_callout_usb_devices() {
        // Smoke: must never panic regardless of host ports.
        let _ = autodetect_grove_port();
    }
}
