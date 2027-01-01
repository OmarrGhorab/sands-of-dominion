//! The server around the stand-in world of the tests, for load tests and client work without the WebAssembly module:
//!   scripts/with-services.sh cargo run --release --example stand_in
use server::{config::Config, run, telemetry};
use simulation_host::fake::FakeEngine;
use std::{env, sync::Arc};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let files = tempfile::tempdir()?;
    let defaults = [
        ("DATABASE_URL", env::var("TEST_DATABASE_URL").unwrap_or_default()),
        ("REDIS_URL", env::var("TEST_REDIS_URL").unwrap_or_default()),
        ("STORAGE_URL", format!("file://{}", files.path().display())),
        ("SIMULATION_WASM", "unused".into()),
        ("CLIENT_ORIGINS", "http://localhost:5173".into()),
        ("SECURE_COOKIES", "false".into()),
        ("LIMIT_SCALE", "1000".into()),
        ("LISTEN", "127.0.0.1:8080".into()),
    ];
    for (name, value) in defaults {
        if env::var_os(name).is_none() {
            // SAFETY: nothing else runs yet that could read the environment.
            unsafe { env::set_var(name, value) };
        }
    }
    let config = Config::from_env()?;
    let _sentry = telemetry::start(&config)?;
    let listener = TcpListener::bind(config.listen).await?;
    let stop = CancellationToken::new();
    let signalled = stop.clone();
    tokio::spawn(async move {
        let _ = tokio::signal::ctrl_c().await;
        signalled.cancel();
    });
    run(config, Arc::new(FakeEngine), listener, stop).await
}
