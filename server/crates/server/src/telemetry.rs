//! Logs, metrics and error reports. None of them carry names, emails, addresses, tokens or chat.
use crate::config::Config;
use anyhow::Result;
use metrics_exporter_prometheus::{Matcher, PrometheusBuilder};
use tracing_subscriber::{EnvFilter, Layer, filter::LevelFilter, layer::SubscriberExt, util::SubscriberInitExt};

/// Keep the guard until the program ends, or the last error reports are lost.
pub fn start(config: &Config) -> Result<sentry::ClientInitGuard> {
    // Without SENTRY_DSN the client does nothing.
    let options = sentry::ClientOptions::new()
        .maybe_release(sentry::release_name!())
        .send_default_pii(false);
    let sentry = sentry::init(options);
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into());
    tracing_subscriber::registry()
        .with(filter)
        .with(tracing_subscriber::fmt::layer().json())
        .with(sentry::integrations::tracing::ErrorLayer::new().with_filter(LevelFilter::ERROR))
        .init();
    if let Some(listen) = config.metrics_listen {
        let seconds = |exponent: i32| 0.000_1 * 2f64.powi(exponent);
        // 0.1 ms to 1.6 s. Plain Prometheus histograms, which an OpenTelemetry collector reads as well.
        let buckets: Vec<f64> = (0..15).map(seconds).collect();
        let bytes: Vec<f64> = (5..22).map(|exponent| 2f64.powi(exponent)).collect();
        PrometheusBuilder::new()
            .with_http_listener(listen)
            .set_buckets_for_metric(Matcher::Suffix("_seconds".into()), &buckets)?
            .set_buckets_for_metric(Matcher::Suffix("_bytes".into()), &bytes)?
            .install()?;
    }
    Ok(sentry)
}
