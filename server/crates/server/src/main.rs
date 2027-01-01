use anyhow::{Context, Result, bail};
use server::{config::Config, connect_database, run, telemetry};
use simulation_host::{Limits, WasmEngine};
use std::{env, sync::Arc};
use tokio::{net::TcpListener, signal::unix, time::Duration};
use tokio_util::sync::CancellationToken;

const USAGE: &str = "usage: sod-server [serve | health | moderator <player name> | season <name>]";

#[tokio::main]
async fn main() -> Result<()> {
    let arguments: Vec<String> = env::args().skip(1).collect();
    match arguments.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [] | ["serve"] => serve().await,
        ["health"] => health().await,
        ["moderator", name] => {
            let changed = sqlx::query("UPDATE users SET moderator = true WHERE name = $1::citext AND NOT guest");
            let changed = changed.bind(name).execute(&database().await?).await?.rows_affected();
            if changed == 0 { bail!("no such account") } else { Ok(()) }
        }
        ["season", name] => {
            sqlx::query("INSERT INTO seasons (name) VALUES ($1)")
                .bind(name)
                .execute(&database().await?)
                .await?;
            Ok(())
        }
        _ => bail!(USAGE),
    }
}

async fn database() -> Result<sqlx::PgPool> {
    connect_database(&env::var("DATABASE_URL").context("DATABASE_URL is not set")?).await
}

async fn serve() -> Result<()> {
    let config = Config::from_env()?;
    let _sentry = telemetry::start(&config)?;
    let wasm = std::fs::read(&config.simulation).context("cannot read SIMULATION_WASM")?;
    let engine = WasmEngine::new(&wasm, Limits::default()).map_err(|error| anyhow::anyhow!("{error:#}"))?;
    let listener = TcpListener::bind(config.listen).await?;
    let stop = CancellationToken::new();
    let signalled = stop.clone();
    tokio::spawn(async move {
        let mut terminate = unix::signal(unix::SignalKind::terminate()).expect("signals are available");
        tokio::select! {
            _ = terminate.recv() => {}
            _ = tokio::signal::ctrl_c() => {}
        }
        signalled.cancel();
    });
    run(config, Arc::new(engine), listener, stop).await
}

/// For container health checks: images without a shell have no curl.
async fn health() -> Result<()> {
    let listen = env::var("LISTEN").unwrap_or_else(|_| "0.0.0.0:8080".into());
    let port = listen.rsplit(':').next().unwrap_or("8080");
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(3))
        .build()?;
    client
        .get(format!("http://127.0.0.1:{port}/health/ready"))
        .send()
        .await?
        .error_for_status()?;
    Ok(())
}
