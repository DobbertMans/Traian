use std::net::SocketAddr;

use clap::{Parser, ValueEnum};
use orbweaver_backend::{
    build_router, classifier, default_fixtures_dir, engine, live, mic, AppState,
};
use orbweaver_contracts::AudioSource;
use tracing_subscriber::EnvFilter;

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliSource {
    Mock,
    Grove,
    Mic,
}

impl From<CliSource> for AudioSource {
    fn from(value: CliSource) -> Self {
        match value {
            CliSource::Mock => AudioSource::Mock,
            CliSource::Grove => AudioSource::Grove,
            CliSource::Mic => AudioSource::Mic,
        }
    }
}

#[derive(Debug, Parser)]
#[command(
    name = "orbweaver-backend",
    about = "OrbWeaver acoustic DSP & decision-support backend"
)]
struct Args {
    /// Audio input source: mock (offline fixture replay), grove (Seeeduino serial), or mic (laptop)
    #[arg(long, value_enum, default_value_t = CliSource::Mock)]
    source: CliSource,

    /// Grove serial port (e.g. /dev/cu.usbserial-0001). With --source grove: audio + control.
    /// With --source mic: hybrid mode, Grove used for button/pot/tamper/env/LED/OLED only
    /// ("auto" = autodetect).
    #[arg(long)]
    port: Option<String>,

    /// Bind address (default localhost only)
    #[arg(long, default_value = "127.0.0.1:8787")]
    bind: SocketAddr,

    /// Trained lab classifier JSON from `train_classifier` (default: transparent physics baseline)
    #[arg(long)]
    model: Option<std::path::PathBuf>,

    /// Disable the HYPOTHETICAL companion-node replay used to show T1/T2 with one physical kit
    #[arg(long)]
    no_companions: bool,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let args = Args::parse();
    let source: AudioSource = args.source.into();
    let fixtures_dir = default_fixtures_dir();
    let state =
        AppState::from_fixtures(source, fixtures_dir).expect("failed to load frozen fixtures");

    match source {
        AudioSource::Mock => {
            if args.port.is_some() {
                tracing::warn!("--port is ignored with --source mock");
            }
        }
        AudioSource::Grove | AudioSource::Mic => {
            let model = match &args.model {
                Some(path) => match classifier::Model::load(path) {
                    Ok(m) => {
                        tracing::info!(version = %m.version(), "lab classifier model loaded");
                        m
                    }
                    Err(err) => {
                        tracing::error!(%err, "cannot load --model");
                        std::process::exit(2);
                    }
                },
                None => classifier::Model::Baseline,
            };
            let _ = state.live.model.set(model);
            engine::spawn_tier_engine(state.clone(), !args.no_companions);
        }
    }
    match source {
        AudioSource::Mock => {}
        AudioSource::Grove => {
            live::spawn_grove(
                args.port.clone(),
                state.live.clone(),
                state.tx.clone(),
                true,
            );
            live::spawn_system_ticker(state.live.clone(), state.tx.clone());
        }
        AudioSource::Mic => {
            if let Err(err) = mic::spawn_mic(state.live.clone(), state.tx.clone()) {
                tracing::error!(%err, "laptop mic unavailable");
                std::process::exit(2);
            }
            // Hybrid (D-26): laptop mic for audio + Grove kit for button/pot/tamper/env/LED/OLED.
            if let Some(port) = &args.port {
                let port = (port != "auto").then(|| port.clone());
                live::spawn_grove(port, state.live.clone(), state.tx.clone(), false);
            }
            live::spawn_system_ticker(state.live.clone(), state.tx.clone());
        }
    }

    let app = build_router(state);
    let listener = tokio::net::TcpListener::bind(args.bind)
        .await
        .expect("failed to bind TCP listener");
    tracing::info!(bind = %args.bind, ?source, "OrbWeaver backend listening");
    axum::serve(listener, app).await.expect("server error");
}
