//! Castles to break, with the real rules: nothing less can say whether a castle stands.
use crate::common::{Server, error, found};
use flate2::read::GzDecoder;
use loadtest::Client;
use protocol::{
    api::{CastlePage, CastleSummary, HistoryEntry, Session},
    generated::{command, view_header},
    messages::{ClientMessage, ErrorCode, MatchInfo, MatchResult, ServerMessage, Style},
};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};
use simulation_host::{Engine, Limits, Result, Simulation, WasmEngine};
use std::{
    io::Read,
    sync::{Arc, LazyLock},
};

/// The real world, which lives two seconds and a half while the server counts one tick, so a siege of ten minutes takes twelve seconds. A computer
/// leads the army of whoever attacks.
struct Hasty;
const HASTE: usize = 50;

static ENGINE: LazyLock<WasmEngine> = LazyLock::new(|| {
    let wasm = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../build/sod.wasm"));
    WasmEngine::new(&wasm.expect("run tools/scripts/build-engine.sh first"), Limits::default()).unwrap()
});

struct HastyWorld {
    world: Box<dyn Simulation>,
    led: bool,
}

fn hasty(world: Option<Box<dyn Simulation>>) -> Option<Box<dyn Simulation>> {
    world.map(|world| Box::new(HastyWorld { world, led: false }) as Box<dyn Simulation>)
}

impl Engine for Hasty {
    fn create(&self, config: &[i32]) -> Result<Option<Box<dyn Simulation>>> {
        ENGINE.create(config).map(hasty)
    }
    fn load(&self, save: &[u8]) -> Result<Option<Box<dyn Simulation>>> {
        ENGINE.load(save).map(hasty)
    }
    fn version(&self) -> &str {
        "hasty"
    }
}

impl Simulation for HastyWorld {
    fn command(&mut self, player: u32, words: &[i32]) -> Result<u32> {
        self.world.command(player, words)
    }
    fn step(&mut self) -> Result<()> {
        if !std::mem::replace(&mut self.led, true) {
            self.world.command(0, &[command::AUTOPILOT, 1, 3, 0, 0, 0])?;
        }
        (0..HASTE).try_for_each(|_| self.world.step())
    }
    fn view(&mut self, viewer: u32, all_tiles: bool) -> Result<Vec<i32>> {
        self.world.view(viewer, all_tiles)
    }
    fn inspect(&mut self, viewer: u32, building: u32) -> Result<Vec<i32>> {
        self.world.inspect(viewer, building)
    }
    fn check_build(&mut self, player: u32, kind: u32, x: u32, y: u32, rotation: u32) -> Result<u32> {
        self.world.check_build(player, kind, x, y, rotation)
    }
    fn save(&mut self) -> Result<Vec<u8>> {
        self.world.save()
    }
    fn checksum(&mut self) -> Result<u64> {
        self.world.checksum()
    }
}

/// Kinds and numbers of two ready armies: one that takes most castles, and one that fails before a good one.
const RAIN: [(u8, u16); 6] = [(6, 30), (9, 50), (26, 2), (27, 2), (30, 3), (31, 6)];
const STORM: [(u8, u16); 6] = [(2, 20), (3, 20), (5, 20), (10, 12), (26, 2), (29, 3)];

/// Plans of the lords, the easiest first and the hardest last.
fn plans() -> Vec<Value> {
    serde_json::from_str(include_str!("../../src/castles.json")).unwrap()
}

async fn start() -> Server {
    let mut server = Server::start().await;
    server.stop().await;
    server.launch(Arc::new(Hasty)).await;
    server
}

async fn publish(server: &Server, session: &Session, body: Value) -> reqwest::Response {
    let request = server.http.post(server.at("/api/castles")).bearer_auth(&session.token);
    request.json(&body).send().await.unwrap()
}

async fn published(server: &Server, session: &Session, name: &str, plan: &Value) -> CastlePage {
    let response = publish(server, session, json!({ "name": name, "plan": plan })).await;
    assert_eq!(response.status(), StatusCode::CREATED, "{}", response.text().await.unwrap());
    response.json().await.unwrap()
}

async fn page(server: &Server, session: &Session, code: &str) -> CastlePage {
    loadtest::get(&server.http, &server.at(&format!("/api/castles/{code}")), &session.token)
        .await
        .unwrap()
}

async fn board(server: &Server, show: &str) -> Vec<CastleSummary> {
    let response = server.http.get(server.at(&format!("/api/castles?show={show}"))).send();
    response.await.unwrap().json().await.unwrap()
}

/// Begins an attack and joins it.
async fn attack(client: &mut Client, castle: &str, side: u8, troops: &[(u8, u16)]) -> MatchInfo {
    let troops = troops.to_vec();
    let castle = castle.to_owned();
    client.send(&ClientMessage::Besiege { castle, side, troops }).await.unwrap();
    let info = found(client).await;
    client.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
    client.wait(|client| (client.tick() > 0).then_some(())).await.unwrap();
    info
}

async fn ended(client: &mut Client) -> MatchResult {
    let pick = |message: &ServerMessage| match message {
        ServerMessage::MatchEnded { result, .. } => Some(result.clone()),
        _ => None,
    };
    // Longer than any single message may take to come.
    tokio::time::timeout(std::time::Duration::from_secs(120), async {
        loop {
            if let Ok(result) = client.expect(pick).await {
                return result;
            }
        }
    })
    .await
    .unwrap()
}

/// A whole attack.
async fn storm(server: &Server, session: &Session, castle: &str, side: u8, troops: &[(u8, u16)]) -> (MatchInfo, MatchResult) {
    let mut client = server.connect(session).await;
    let info = attack(&mut client, castle, side, troops).await;
    let result = ended(&mut client).await;
    (info, result)
}

async fn replay(server: &Server, session: &Session, info: &MatchInfo) -> Value {
    let request = server.http.get(server.at(&format!("/api/matches/{}/replay", info.id)));
    let file = request.bearer_auth(&session.token).send().await.unwrap();
    let mut text = String::new();
    GzDecoder::new(file.bytes().await.unwrap().as_ref())
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

#[tokio::test]
async fn a_castle_is_tried_by_the_lords_before_anybody_sees_it() {
    let server = start().await;
    let (owner, guest) = (server.account("Builder").await, server.guest().await);
    let plan = &plans()[0];
    let castle = published(&server, &owner, "  Sand Fort ", plan).await;
    assert_eq!(
        (castle.castle.name.as_str(), castle.mine, castle.trial.len()),
        ("Sand Fort", true, 12)
    );
    let fastest = castle.trial.iter().map(|trial| trial.ticks).min().unwrap();
    assert_eq!((castle.castle.broken, castle.castle.survived), (true, fastest));
    assert_eq!(castle.plan.men.len(), plan["men"].as_array().unwrap().len());

    let code = castle.castle.code;
    let seen = page(&server, &guest, &code.to_lowercase()).await;
    assert_eq!((seen.mine, seen.plan.men.len()), (false, 0), "the garrison is a surprise");
    assert_eq!(seen.plan.buildings, castle.plan.buildings);
    let stranger = server
        .http
        .get(server.at(&format!("/api/castles/{code}")))
        .send()
        .await
        .unwrap();
    assert_eq!(stranger.status(), StatusCode::OK, "a link opens without an account");

    let refusal = async |session: &Session, body: Value| {
        let response = publish(&server, session, body).await;
        response.json::<protocol::api::ApiError>().await.unwrap().code
    };
    let mut rich = plan.clone();
    for i in 0..30 {
        rich["men"]
            .as_array_mut()
            .unwrap()
            .push(json!([7, i % 31, 15 + i / 31, 0, 0]));
    }
    rich["buildings"].as_array_mut().unwrap().push(json!([10, 1, 1, 0]));
    assert_eq!(
        refusal(&owner, json!({ "name": "Rich", "plan": rich })).await,
        ErrorCode::InvalidRequest
    );
    assert_eq!(
        refusal(&owner, json!({ "name": " ", "plan": plan })).await,
        ErrorCode::InvalidRequest
    );

    for name in ["One", "Two"] {
        published(&server, &guest, name, plan).await;
    }
    assert_eq!(
        refusal(&guest, json!({ "name": "Three", "plan": plan })).await,
        ErrorCode::LimitReached
    );
    assert_eq!(board(&server, "lords").await.len(), 4);
    let new = board(&server, "new").await;
    assert_eq!(
        new.iter().map(|castle| &castle.code).collect::<Vec<_>>(),
        [&code],
        "guests are not listed"
    );
    assert!(board(&server, "ranked").await.is_empty());

    let withdraw = async |session: &Session, code: &str| {
        let url = server.at(&format!("/api/castles/{code}"));
        let request = server.http.request(Method::DELETE, url).bearer_auth(&session.token);
        request.send().await.unwrap().status()
    };
    assert_eq!(withdraw(&guest, &code).await, StatusCode::NOT_FOUND);
    assert_eq!(withdraw(&owner, "SCORPION").await, StatusCode::NOT_FOUND);
    assert_eq!(withdraw(&owner, &code).await, StatusCode::NO_CONTENT);
    assert!(board(&server, "new").await.is_empty());
}

#[tokio::test]
async fn whoever_takes_a_castle_lowers_its_score_except_its_owner() {
    let server = start().await;
    let (owner, guest) = (server.account("Builder").await, server.guest().await);
    let castle = published(&server, &owner, "Sand Fort", &plans()[0]).await.castle;

    let (own, first) = tokio::join!(
        storm(&server, &owner, &castle.code, 3, &RAIN),
        storm(&server, &guest, &castle.code, 0, &STORM),
    );
    assert_eq!((own.1.winner_team, first.1.winner_team), (Some(0), Some(0)));
    let (info, result) = first;
    assert_eq!(info.style, Style::Siege);
    assert_eq!(info.castle.as_ref().unwrap().owner.as_deref(), Some("Builder"));

    let seen = page(&server, &owner, &castle.code).await;
    assert_eq!((seen.castle.attempts, seen.castle.breaks, seen.castle.held), (1, 1, 0));
    assert_eq!(seen.castle.survived, castle.survived.min(result.ticks as i32));
    assert_eq!(seen.breakers.len(), 1);
    assert_eq!(
        (seen.breakers[0].id, seen.breakers[0].player.as_str()),
        (info.id, guest.profile.name.as_str())
    );
    assert_eq!(seen.attacks.len(), 2, "the owner sees every attack");
    assert!(page(&server, &guest, &castle.code).await.attacks.is_empty());

    // The replay holds the castle as commands, and shows the same siege to everybody.
    let replay = replay(&server, &guest, &info).await;
    let config: Vec<i32> = serde_json::from_value(replay["config"].clone()).unwrap();
    let mut world = Hasty.create(&config).unwrap().unwrap();
    let mut commands = replay["commands"].as_array().unwrap().iter().peekable();
    for tick in 0..=replay["ticks"].as_u64().unwrap() {
        if tick > 0 {
            world.step().unwrap();
        }
        while let Some(entry) = commands.next_if(|entry| entry[0].as_u64() == Some(tick)) {
            let words: Vec<i32> = serde_json::from_value(entry[2].clone()).unwrap();
            assert_eq!(world.command(entry[1].as_u64().unwrap() as u32, &words).unwrap(), 0);
        }
    }
    let last = replay["checksums"].as_array().unwrap().last().unwrap();
    assert_eq!(format!("{:x}", world.checksum().unwrap()), last[1].as_str().unwrap());

    let history = server.at(&format!("/api/players/{}/matches", guest.profile.id));
    let history: Vec<HistoryEntry> = loadtest::get(&server.http, &history, &guest.token).await.unwrap();
    assert_eq!(history[0].castle.as_deref(), Some("Sand Fort"));
}

#[tokio::test]
async fn a_castle_earns_its_place_by_what_it_holds_off() {
    let server = start().await;
    let owner = server.account("Builder").await;
    let strong = plans().pop().unwrap();
    let castle = published(&server, &owner, "High Walls", &strong).await.castle;
    let held = async || page(&server, &owner, &castle.code).await.castle;

    // Walking away says nothing, and neither does a defeat of somebody who has never taken a castle.
    let (idler, guest) = (server.account("Idler").await, server.guest().await);
    let mut client = server.connect(&idler).await;
    attack(&mut client, &castle.code, 1, &STORM).await;
    client.send(&ClientMessage::Resign).await.unwrap();
    assert_ne!(ended(&mut client).await.winner_team, Some(0));
    drop(client);
    let (_, lost) = storm(&server, &idler, &castle.code, 1, &STORM).await;
    assert_eq!(lost.winner_team, Some(1));
    let seen = held().await;
    assert_eq!((seen.attempts, seen.held, seen.rank), (2, 0, None));

    // Three who have proven that they can, and a guest who has too.
    let good = [
        server.account("Amal").await,
        server.account("Basim").await,
        server.account("Dina").await,
        guest,
    ];
    let siege = async |session: &Session, castle: &str| {
        // One side of the land each, so the sieges differ.
        let (info, result) = storm(&server, session, castle, 2, if castle == "SCORPION" { &RAIN } else { &STORM }).await;
        assert!(info.castle.is_some());
        result.winner_team
    };
    let proven = tokio::join!(
        siege(&good[0], "SCORPION"),
        siege(&good[1], "SCORPION"),
        siege(&good[2], "SCORPION"),
        siege(&good[3], "scorpion")
    );
    assert_eq!(proven, (Some(0), Some(0), Some(0), Some(0)));
    assert_eq!(held().await.held, 0);
    tokio::join!(
        siege(&good[0], &castle.code),
        siege(&good[1], &castle.code),
        siege(&good[2], &castle.code),
        siege(&good[3], &castle.code)
    );
    let seen = held().await;
    assert_eq!((seen.held, seen.breaks, seen.rank), (3, 0, Some(1)), "{seen:?}");
    assert_eq!(seen.survived, castle.survived);
    assert_eq!(board(&server, "ranked").await[0].code, castle.code);
    assert!(board(&server, "new").await.is_empty());
}

#[tokio::test]
async fn a_siege_survives_a_restart_and_refuses_what_an_army_may_not_be() {
    let mut server = start().await;
    let guest = server.guest().await;
    let mut client = server.connect(&guest).await;
    for (castle, side, troops) in [
        ("NOBODY", 0, RAIN.to_vec()),
        ("SCORPION", 7, RAIN.to_vec()),
        ("SCORPION", 0, vec![(3, 5000)]),
        ("SCORPION", 0, vec![(27, 3)]),
        ("SCORPION", 0, Vec::new()),
    ] {
        let castle = castle.to_owned();
        client.send(&ClientMessage::Besiege { castle, side, troops }).await.unwrap();
        assert!(matches!(
            error(&mut client).await,
            ErrorCode::NotFound | ErrorCode::InvalidRequest
        ));
    }
    let left: i64 = sqlx::query_scalar("SELECT (SELECT count(*) FROM matches) + (SELECT count(*) FROM castle_attacks)")
        .fetch_one(&server.db)
        .await
        .unwrap();
    assert_eq!(left, 0, "a refused attack leaves no trace");

    let info = attack(&mut client, "SCORPION", 0, &RAIN).await;
    let plan = client.view[view_header::BUILDINGS];
    assert!(plan > 0, "the walls are seen from the camp");
    client.wait(|client| (client.tick() >= 200).then_some(())).await.unwrap();
    server.stop().await;
    server.launch(Arc::new(Hasty)).await;
    let (mut client, _, current) = server.connect_full(&guest).await;
    assert_eq!(current.as_ref().and_then(|info| info.castle.clone()), info.castle);
    client.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
    client.wait(|client| (client.tick() > 200).then_some(())).await.unwrap();
    assert_eq!(client.view[view_header::BUILDINGS], plan, "the castle is laid out once");
    client.send(&ClientMessage::Resign).await.unwrap();
    assert_ne!(ended(&mut client).await.winner_team, Some(0));
}
