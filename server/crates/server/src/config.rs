//! Configuration from environment variables. `deployment/.env.example` documents them.
use anyhow::{Context, Result};
use std::{env, net::SocketAddr, path::PathBuf, str::FromStr, time::Duration};

#[derive(Clone, Debug)]
pub struct Config {
    pub listen: SocketAddr,
    /// Prometheus scrapes here. Never expose it to the internet.
    pub metrics_listen: Option<SocketAddr>,
    pub database_url: String,
    pub redis_url: String,
    /// `file:///var/lib/sod` or `s3://bucket`.
    pub storage_url: String,
    pub simulation: PathBuf,
    /// Names this process. Matches resume on the server with the same name.
    pub server_name: String,
    /// Origins of the web client.
    pub origins: Vec<String>,
    /// Proxies in front that append to `X-Forwarded-For`.
    pub proxy_hops: usize,
    pub secure_cookies: bool,
    /// Multiplies every request limit. Only load tests need more than 1.
    pub limit_scale: u32,
    pub google: Option<GoogleConfig>,
    pub matches: MatchConfig,
}

#[derive(Clone, Debug)]
pub struct GoogleConfig {
    pub client_id: String,
    pub client_secret: String,
    /// Public address of this server, such as `https://api.example.com`.
    pub public_url: String,
    pub authorize_url: String,
    pub token_url: String,
    pub userinfo_url: String,
}

#[derive(Clone, Copy, Debug)]
pub struct MatchConfig {
    /// A ceiling below what the cores allow, for a machine with other work. See `Hub::has_capacity`.
    pub max_matches: usize,
    /// How long a player who lost the connection keeps the slot.
    pub grace: Duration,
    /// How long a match waits for players to load.
    pub loading: Duration,
    pub spectator_delay: Duration,
    pub max_pause: Duration,
    pub checkpoint_ticks: u32,
    pub max_ticks: u32,
    /// Views each second under good conditions: 20, 10 or 5.
    pub view_rate: u32,
}

impl Default for MatchConfig {
    fn default() -> Self {
        Self {
            max_matches: usize::MAX,
            grace: Duration::from_secs(120),
            loading: Duration::from_secs(60),
            spectator_delay: Duration::from_secs(120),
            max_pause: Duration::from_secs(300),
            checkpoint_ticks: 1200,
            max_ticks: 20 * 60 * 60 * 4,
            view_rate: 10,
        }
    }
}

fn optional(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.is_empty())
}

fn required(name: &str) -> Result<String> {
    optional(name).with_context(|| format!("{name} is not set"))
}

fn parsed<T: FromStr>(name: &str, default: T) -> Result<T>
where
    T::Err: std::error::Error + Send + Sync + 'static,
{
    optional(name).map_or(Ok(default), |value| {
        value.parse().with_context(|| format!("{name} is not valid"))
    })
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let defaults = MatchConfig::default();
        let seconds = |name, default: Duration| parsed(name, default.as_secs()).map(Duration::from_secs);
        let google = match (optional("GOOGLE_CLIENT_ID"), optional("GOOGLE_CLIENT_SECRET")) {
            (Some(client_id), Some(client_secret)) => Some(GoogleConfig {
                client_id,
                client_secret,
                public_url: required("PUBLIC_URL")?,
                authorize_url: "https://accounts.google.com/o/oauth2/v2/auth".into(),
                token_url: "https://oauth2.googleapis.com/token".into(),
                userinfo_url: "https://openidconnect.googleapis.com/v1/userinfo".into(),
            }),
            _ => None,
        };
        let matches = MatchConfig {
            max_matches: parsed("MAX_MATCHES", defaults.max_matches)?,
            grace: seconds("RECONNECT_SECONDS", defaults.grace)?,
            loading: seconds("LOADING_SECONDS", defaults.loading)?,
            spectator_delay: seconds("SPECTATOR_DELAY_SECONDS", defaults.spectator_delay)?,
            view_rate: parsed("VIEW_RATE", defaults.view_rate)?,
            ..defaults
        };
        anyhow::ensure!([5, 10, 20].contains(&matches.view_rate), "VIEW_RATE must be 5, 10 or 20");
        Ok(Self {
            listen: parsed("LISTEN", ([0, 0, 0, 0], 8080).into())?,
            metrics_listen: optional("METRICS_LISTEN")
                .map(|at| at.parse().context("METRICS_LISTEN is not valid"))
                .transpose()?,
            database_url: required("DATABASE_URL")?,
            redis_url: required("REDIS_URL")?,
            storage_url: required("STORAGE_URL")?,
            simulation: required("SIMULATION_WASM")?.into(),
            server_name: optional("SERVER_NAME").unwrap_or_else(|| "main".into()),
            origins: required("CLIENT_ORIGINS")?
                .split(',')
                .map(|origin| origin.trim().trim_end_matches('/').to_owned())
                .collect(),
            proxy_hops: parsed("PROXY_HOPS", 0)?,
            secure_cookies: parsed("SECURE_COOKIES", true)?,
            limit_scale: parsed("LIMIT_SCALE", 1)?,
            google,
            matches,
        })
    }
}
