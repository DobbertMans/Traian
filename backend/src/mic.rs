//! Laptop-microphone fallback (`--source mic`), honesty label
//! "Analiza audio: microfonul laptopului (prototip)".
//!
//! Captures the default input device via `cpal`, mixes to mono, anti-alias filters and resamples
//! to 8 kHz, then feeds the same `LivePipeline` as the Grove kit. Samples are processed in memory
//! and immediately discarded — nothing is written to disk (Guardrail 5).
//!
//! Built on macOS (CoreAudio) and Windows (WASAPI) only; other targets report a clear error so
//! Linux CI needs no ALSA headers.

use std::sync::Arc;

use orbweaver_contracts::AudioSource;
use tokio::sync::broadcast;

use crate::live::LiveShared;

#[cfg(any(target_os = "macos", target_os = "windows"))]
pub fn spawn_mic(
    shared: Arc<LiveShared>,
    tx: broadcast::Sender<String>,
) -> Result<std::thread::JoinHandle<()>, String> {
    use std::sync::mpsc;

    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{SampleFormat, StreamConfig};

    use crate::dsp::{ClipRule, Resampler};
    use crate::live::LivePipeline;

    let (ready_tx, ready_rx) = mpsc::channel::<Result<(), String>>();
    let handle = std::thread::Builder::new()
        .name("laptop-mic".to_string())
        .spawn(move || {
            let setup = || -> Result<(cpal::Stream, u32, mpsc::Receiver<Vec<f32>>), String> {
                let host = cpal::default_host();
                let device = host
                    .default_input_device()
                    .ok_or("no default audio input device")?;
                let supported = device
                    .default_input_config()
                    .map_err(|e| format!("no input config: {e}"))?;
                let format = supported.sample_format();
                let config: StreamConfig = supported.into();
                let channels = usize::from(config.channels.max(1));
                let rate = config.sample_rate.0;
                tracing::info!(
                    device = device.name().unwrap_or_default(),
                    rate,
                    channels,
                    ?format,
                    "laptop mic opened"
                );

                let (stx, srx) = mpsc::sync_channel::<Vec<f32>>(64);
                let err_fn = |err| tracing::warn!(%err, "mic stream error");
                macro_rules! build {
                    ($t:ty, $conv:expr) => {{
                        let stx = stx.clone();
                        device.build_input_stream(
                            &config,
                            move |data: &[$t], _: &cpal::InputCallbackInfo| {
                                let mono: Vec<f32> = data
                                    .chunks(channels)
                                    .map(|f| {
                                        f.iter().map(|&s| $conv(s)).sum::<f32>() / f.len() as f32
                                    })
                                    .collect();
                                let _ = stx.try_send(mono);
                            },
                            err_fn,
                            None,
                        )
                    }};
                }
                let stream = match format {
                    SampleFormat::F32 => build!(f32, |s: f32| s),
                    SampleFormat::I16 => build!(i16, |s: i16| f32::from(s) / 32_768.0),
                    SampleFormat::U16 => build!(u16, |s: u16| (f32::from(s) - 32_768.0) / 32_768.0),
                    SampleFormat::I32 => build!(i32, |s: i32| s as f32 / 2_147_483_648.0),
                    other => return Err(format!("unsupported mic sample format {other:?}")),
                }
                .map_err(|e| format!("cannot build mic stream: {e}"))?;
                stream
                    .play()
                    .map_err(|e| format!("cannot start mic: {e}"))?;
                Ok((stream, rate, srx))
            };

            let (_stream, rate, srx) = match setup() {
                Ok(v) => {
                    let _ = ready_tx.send(Ok(()));
                    v
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(e));
                    return;
                }
            };
            shared.set_link_up(true);
            let mut pipeline =
                LivePipeline::new(AudioSource::Mic, ClipRule::Symmetric, shared.clone(), tx);
            let mut resampler = Resampler::new(rate);
            let mut buf = Vec::with_capacity(4096);
            while let Ok(chunk) = srx.recv() {
                buf.clear();
                resampler.process(&chunk, &mut buf);
                pipeline.on_samples(&buf);
            }
            shared.set_link_up(false);
            tracing::warn!("laptop mic stream ended");
        })
        .map_err(|e| format!("failed to spawn mic thread: {e}"))?;

    ready_rx
        .recv()
        .map_err(|_| "mic thread exited during setup".to_string())??;
    Ok(handle)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn spawn_mic(
    _shared: Arc<LiveShared>,
    _tx: broadcast::Sender<String>,
) -> Result<std::thread::JoinHandle<()>, String> {
    Err(format!(
        "--source mic ({:?}) is only built on macOS / Windows; use --source grove or mock",
        AudioSource::Mic
    ))
}
