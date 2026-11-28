use std::net::SocketAddr;

use clap::{Parser, ValueEnum};
use orbweaver_backend::{build_router, default_fixtures_dir, AppState};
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

    /// Serial port path when --source grove (e.g. /dev/cu.usbserial-0001)
    #[arg(long)]
    port: Option<String>,

    /// Bind address (default localhost only)
    #[arg(long, default_value = "127.0.0.1:8787")]
    bind: SocketAddr,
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

    if let Some(port) = &args.port {
        tracing::info!(%port, "Serial port configured (Grove reader implemented by P2 in Gate 1)");
    }

    let app = build_router(state);
    let listener = tokio::net::TcpListener::bind(args.bind)
        .await
        .expect("failed to bind TCP listener");
    tracing::info!(bind = %args.bind, ?source, "OrbWeaver backend listening");
    axum::serve(listener, app).await.expect("server error");
}
