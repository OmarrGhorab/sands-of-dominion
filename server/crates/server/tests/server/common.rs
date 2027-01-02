//! Starts real servers on free ports, each with its own database.
use loadtest::Client;
use protocol::{
    api::Session,
    messages::{ClientMessage, MatchInfo, PlayerResult, Reward, Room, RoomSettings, ServerMessage, Style},
};
use server::config::{Config, MatchConfig};
use simulation_host::{Engine, fake::FakeEngine};
use sqlx::{Connection, PgConnection, PgPool};
use std::{sync::Arc, time::Duration};
use tempfile::TempDir;
use tokio::{net::TcpListener, task::JoinHandle};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub const ORIGIN: &str = "https://play.test";

pub struct Server {
    pub url: String,
    pub config: Config,
    pub http: reqwest::Client,
    pub db: PgPool,
    _files: TempDir,
    stop: CancellationToken,
    running: Option<JoinHandle<anyhow::Result<()>>>,
}

fn service(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| panic!("{name} is not set, run scripts/with-services.sh cargo test"))
}

impl Server {
    pub async fn start() -> Self {
        Self::with(|_| {}).await
    }

    pub async fn with(change: impl FnOnce(&mut Config)) -> Self {
        // RUST_LOG=error shows what the servers complain about.
        let _ = tracing_subscriber::fmt()
            .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
            .with_test_writer()
            .try_init();
        let admin = service("TEST_DATABASE_URL");
        let name = format!("test_{}", Uuid::new_v4().simple());
        let mut connection = PgConnection::connect(&admin).await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("CREATE DATABASE {name}")))
            .execute(&mut connection)
            .await
            .unwrap();
        let files = TempDir::new().unwrap();
        let mut config = Config {
            listen: ([127, 0, 0, 1], 0).into(),
            metrics_listen: None,
            database_url: format!("{}/{name}", admin.rsplit_once('/').unwrap().0),
            redis_url: service("TEST_REDIS_URL"),
            storage_url: format!("file://{}", files.path().display()),
            simulation: "unused".into(),
            server_name: name,
            origins: vec![ORIGIN.into()],
            proxy_hops: 1,
            secure_cookies: false,
            limit_scale: 1000,
            google: None,
            matches: MatchConfig {
                spectator_delay: Duration::from_secs(1),
                ..MatchConfig::default()
            },
        };
        change(&mut config);
        let mut server = Self {
            url: String::new(),
            db: PgPool::connect_lazy(&config.database_url).unwrap(),
            config,
            http: reqwest::Client::builder().no_proxy().build().unwrap(),
            _files: files,
            stop: CancellationToken::new(),
            running: None,
        };
        server.launch(Arc::new(FakeEngine)).await;
        server
    }

    pub async fn launch(&mut self, engine: Arc<dyn Engine>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        self.url = format!("http://{}", listener.local_addr().unwrap());
        self.stop = CancellationToken::new();
        self.running = Some(tokio::spawn(server::run(
            self.config.clone(),
            engine,
            listener,
            self.stop.clone(),
        )));
        for _ in 0..200 {
            if self
                .http
                .get(self.at("/health/ready"))
                .send()
                .await
                .is_ok_and(|r| r.status().is_success())
            {
                return;
            }
            if self.running.as_ref().unwrap().is_finished() {
                panic!("the server stopped: {:?}", self.running.take().unwrap().await);
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the server did not start");
    }

    /// Stops as on SIGTERM.
    pub async fn stop(&mut self) {
        self.stop.cancel();
        self.running.take().unwrap().await.unwrap().unwrap();
    }

    pub fn at(&self, path: &str) -> String {
        format!("{}{path}", self.url)
    }

    pub async fn guest(&self) -> Session {
        loadtest::guest(&self.http, &self.url).await.unwrap()
    }

    pub async fn account(&self, name: &str) -> Session {
        let body = serde_json::json!({ "name": name, "email": format!("{}@example.test", name.to_lowercase().replace(' ', "-")), "password": "correct horse" });
        let response = self
            .http
            .post(self.at("/api/auth/register"))
            .json(&body)
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success(), "{}", response.text().await.unwrap());
        response.json().await.unwrap()
    }

    /// Connects and waits for the welcome.
    pub async fn connect(&self, session: &Session) -> Client {
        self.connect_full(session).await.0
    }

    pub async fn connect_full(&self, session: &Session) -> (Client, Option<Room>, Option<MatchInfo>) {
        let mut client = Client::connect(&self.url, &session.token).await.unwrap();
        let (room, current) = client
            .expect(|message| match message {
                ServerMessage::Welcome { room, current, .. } => Some((room.clone(), current.clone())),
                _ => None,
            })
            .await
            .unwrap();
        (client, room, current)
    }

    /// Two guests in a started match, both receiving views.
    pub async fn duel(&self) -> Duel {
        let sessions = [self.guest().await, self.guest().await];
        self.duel_of(sessions).await
    }

    pub async fn duel_of(&self, sessions: [Session; 2]) -> Duel {
        let mut host = self.connect(&sessions[0]).await;
        let mut guest = self.connect(&sessions[1]).await;
        host.send(&ClientMessage::CreateRoom {
            settings: settings(),
            players: 2,
        })
        .await
        .unwrap();
        let code = room(&mut host, |_| true).await.code;
        guest.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
        guest.send(&ClientMessage::Ready { ready: true }).await.unwrap();
        room(&mut host, |room| format!("{room:?}").contains("ready: true")).await;
        host.send(&ClientMessage::Start).await.unwrap();
        let info = found(&mut host).await;
        found(&mut guest).await;
        for client in [&mut host, &mut guest] {
            client.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
        }
        for client in [&mut host, &mut guest] {
            client.wait(|client| (client.tick() > 0).then_some(())).await.unwrap();
        }
        Duel {
            id: info.id,
            sessions,
            players: [host, guest],
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop.cancel();
    }
}

pub struct Duel {
    pub id: Uuid,
    pub sessions: [Session; 2],
    pub players: [Client; 2],
}

pub fn settings() -> RoomSettings {
    RoomSettings {
        name: "Test".into(),
        style: Style::FreeForAll,
        public: true,
        map: 0,
        size: 64,
        seed: Some(7),
        start_scale: 20,
        no_fog: false,
        reckoning: false,
        land: false,
        riches: false,
        mechanics: 0,
        spectators: true,
    }
}

pub async fn room(client: &mut Client, test: impl Fn(&Room) -> bool) -> Room {
    let pick = |message: &ServerMessage| match message {
        ServerMessage::Room { room } if test(room) => Some(room.clone()),
        _ => None,
    };
    client.expect(pick).await.unwrap()
}

pub async fn found(client: &mut Client) -> MatchInfo {
    let pick = |message: &ServerMessage| match message {
        ServerMessage::MatchFound { info } => Some(info.clone()),
        _ => None,
    };
    client.expect(pick).await.unwrap()
}

/// What a match changed for this player.
pub async fn settled(client: &mut Client) -> (PlayerResult, Reward) {
    let pick = |message: &ServerMessage| match message {
        ServerMessage::Settled { result, reward, .. } => Some((result.clone(), reward.clone())),
        _ => None,
    };
    client.expect(pick).await.unwrap()
}

pub async fn error(client: &mut Client) -> protocol::messages::ErrorCode {
    let pick = |message: &ServerMessage| match message {
        ServerMessage::Error { code, .. } => Some(*code),
        _ => None,
    };
    client.expect(pick).await.unwrap()
}
