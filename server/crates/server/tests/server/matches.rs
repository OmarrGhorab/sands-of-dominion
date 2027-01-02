use crate::common::{Duel, Server, error, found, room, settings};
use flate2::read::GzDecoder;
use loadtest::Client;
use protocol::{
    api::{HistoryEntry, LiveMatch},
    generated::{building, command, reject, view_header},
    messages::{
        Channel, ClientMessage, EndReason, ErrorCode, MAX_SLOTS, MatchResult, MatchState, Occupant, Outcome, RoomSettings,
        ServerMessage,
    },
    view::Layout,
    wire::{ClientFrame, THROTTLED},
};
use serde_json::Value;
use simulation_host::{Engine, Result, Simulation, fake::FakeEngine};
use std::{io::Read, sync::Arc, time::Duration};
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

pub async fn ended(client: &mut Client) -> MatchResult {
    client
        .expect(|m| {
            if let ServerMessage::MatchEnded { result, .. } = m {
                Some(result.clone())
            } else {
                None
            }
        })
        .await
        .unwrap()
}

pub async fn state(client: &mut Client, test: impl Fn(&MatchState) -> bool) -> MatchState {
    let pick = |m: &ServerMessage| match m {
        ServerMessage::MatchState { state } if test(state) => Some(state.clone()),
        _ => None,
    };
    client.expect(pick).await.unwrap()
}

pub async fn reach(client: &mut Client, tick: i32) {
    client.wait(|client| (client.tick() >= tick).then_some(())).await.unwrap();
}

pub fn own_units(client: &Client, slot: u8) -> Vec<i32> {
    client
        .units()
        .into_iter()
        .filter(|(_, owner)| *owner == slot)
        .map(|(id, _)| id)
        .collect()
}

pub fn march(units: &[i32], x: i32, y: i32) -> Vec<i32> {
    [&[command::MOVE, x, y, 0, 0, units.len() as i32], units].concat()
}

pub const BUILD: [i32; 6] = [command::BUILD, 2, 30, 30, 0, 0];

/// Runs the replay from its first tick on a fresh world and compares every checksum.
pub async fn verify_replay(server: &Server, id: Uuid, token: &str) -> Value {
    let file = server
        .http
        .get(server.at(&format!("/api/matches/{id}/replay")))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    let mut text = String::new();
    GzDecoder::new(file.bytes().await.unwrap().as_ref())
        .read_to_string(&mut text)
        .unwrap();
    let replay: Value = serde_json::from_str(&text).unwrap();
    let config: Vec<i32> = serde_json::from_value(replay["config"].clone()).unwrap();
    let mut world = FakeEngine.create(&config).unwrap().unwrap();
    let mut commands = replay["commands"].as_array().unwrap().iter().peekable();
    let checksums: Vec<(u64, String)> = serde_json::from_value(replay["checksums"].clone()).unwrap();
    assert!(!checksums.is_empty());
    let mut checksums = checksums.into_iter().peekable();
    for tick in 0..=replay["ticks"].as_u64().unwrap() {
        if tick > 0 {
            world.step().unwrap();
        }
        // Periodic checksums are taken before the commands of their tick, the last one after them.
        while let Some((_, sum)) = checksums.next_if(|(at, _)| *at == tick && checksums_left(&replay, tick)) {
            assert_eq!(format!("{:x}", world.checksum().unwrap()), sum, "tick {tick}");
        }
        while let Some(entry) = commands.next_if(|entry| entry[0].as_u64() == Some(tick)) {
            let words: Vec<i32> = serde_json::from_value(entry[2].clone()).unwrap();
            world.command(entry[1].as_u64().unwrap() as u32, &words).unwrap();
        }
    }
    let last = replay["checksums"].as_array().unwrap().last().unwrap();
    assert_eq!(format!("{:x}", world.checksum().unwrap()), last[1].as_str().unwrap());
    replay
}

fn checksums_left(replay: &Value, tick: u64) -> bool {
    tick < replay["ticks"].as_u64().unwrap()
}

#[tokio::test]
async fn a_duel_from_room_to_replay() {
    let server = Server::start().await;
    let Duel {
        id,
        sessions,
        players: [mut a, mut b],
    } = server.duel().await;
    let mine = own_units(&a, 0);
    assert_eq!(mine.len(), 12);
    assert!(own_units(&a, 1).is_empty(), "the enemy is hidden in the fog");
    assert_eq!(a.order(march(&mine, 20 * 1024, 20 * 1024)).await.unwrap(), 0);
    assert_eq!(a.order(BUILD.to_vec()).await.unwrap(), 0);
    assert_eq!(a.order(BUILD.to_vec()).await.unwrap(), reject::OCCUPIED as u32);
    let theirs = own_units(&b, 1);
    assert_eq!(a.order(march(&theirs, 1024, 1024)).await.unwrap(), reject::NOT_YOURS as u32);
    let layout = Layout::of(&a.view).unwrap();
    let house = a.view[layout.buildings.start + building::ID] as u32;
    assert!(!a.inspect(house).await.unwrap().is_empty());
    assert!(b.inspect(house).await.unwrap().is_empty());

    let chat = |channel, text: &str| ClientMessage::Chat {
        channel,
        text: text.into(),
    };
    b.send(&chat(Channel::Team, "secret")).await.unwrap();
    b.send(&chat(Channel::Match, "good luck")).await.unwrap();
    let heard = a
        .expect(|m| {
            if let ServerMessage::Chat { text, .. } = m {
                Some(text.clone())
            } else {
                None
            }
        })
        .await
        .unwrap();
    assert_eq!(heard, "good luck", "team chat stays in the team");

    let tick = a.tick();
    reach(&mut a, tick + 220).await;
    b.send(&ClientMessage::Resign).await.unwrap();
    let result = ended(&mut a).await;
    assert_eq!((result.reason, result.winner_team), (EndReason::Conquest, Some(0)));
    assert_eq!(result.players[0].outcome, Outcome::Victory);
    assert_eq!(ended(&mut b).await.players[1].outcome, Outcome::Defeat);
    assert_eq!(a.view[view_header::WINNER_TEAM], 0, "the last view shows the end");
    room(&mut a, |room| room.playing.is_none()).await;

    let url = server.at(&format!("/api/players/{}/matches", sessions[1].profile.id));
    let history: Vec<HistoryEntry> = loadtest::get(&server.http, &url, &sessions[0].token).await.unwrap();
    assert!(history[0].id == id && history[0].replay && history[0].outcome == Outcome::Defeat);
    let replay = verify_replay(&server, id, &sessions[0].token).await;
    assert!(!replay.to_string().contains(&sessions[0].profile.name));
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM match_log")
        .fetch_one(&server.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[tokio::test]
async fn a_lost_connection_resumes_with_a_full_view() {
    let server = Server::start().await;
    let Duel {
        id,
        sessions,
        players: [mut a, mut b],
    } = server.duel().await;
    let units = own_units(&b, 1);
    b.order(march(&units, 40_000, 40_000)).await.unwrap();
    drop(b);
    let missing = state(&mut a, |state| !state.missing.is_empty()).await;
    assert!(missing.missing[0].slot == 1 && missing.missing[0].seconds > 100);
    let (mut b, _, current) = server.connect_full(&sessions[1]).await;
    assert_eq!(current.as_ref().map(|info| (info.id, info.you)), Some((id, Some(1))));
    b.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    b.wait(|client| (client.number > 0).then_some(())).await.unwrap();
    assert_eq!(b.view[view_header::TILES], 64 * 64, "every tile again");
    assert_eq!(own_units(&b, 1), units);
    state(&mut a, |state| state.missing.is_empty()).await;
    assert_eq!(b.order(march(&units, 1024, 1024)).await.unwrap(), 0);
}

#[tokio::test]
async fn whoever_stays_away_forfeits() {
    let server = Server::with(|config| config.matches.grace = Duration::from_millis(500)).await;
    let Duel { players: [mut a, b], .. } = server.duel().await;
    drop(b);
    assert_eq!(ended(&mut a).await.winner_team, Some(0));
}

#[tokio::test]
async fn a_steward_rules_for_whoever_leaves_a_larger_match() {
    let server = Server::with(|config| config.matches.grace = Duration::from_millis(500)).await;
    let sessions = [server.guest().await, server.guest().await];
    let (mut a, mut b) = (server.connect(&sessions[0]).await, server.connect(&sessions[1]).await);
    a.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 3,
    })
    .await
    .unwrap();
    let code = room(&mut a, |_| true).await.code;
    b.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
    b.send(&ClientMessage::Ready { ready: true }).await.unwrap();
    a.send(&ClientMessage::SetSlot {
        slot: 2,
        occupant: Occupant::Computer {
            personality: 0,
            difficulty: 0,
        },
    })
    .await
    .unwrap();
    room(&mut a, |room| format!("{room:?}").contains("ready: true")).await;
    a.send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut a).await.id;
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    }
    state(&mut a, |state| !state.loading).await;
    drop(b);
    state(&mut a, |state| !state.missing.is_empty()).await;
    state(&mut a, |state| state.missing.is_empty()).await;
    let tick = a.tick();
    reach(&mut a, tick + 20).await;
    assert_eq!(a.view[view_header::WINNER_TEAM], 255, "the match goes on");
    let mut b = server.connect(&sessions[1]).await;
    b.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    b.wait(|client| (client.number > 0).then_some(())).await.unwrap();
    assert_eq!(b.order(BUILD.to_vec()).await.unwrap(), 0, "and takes the realm back");
}

#[tokio::test]
async fn a_match_starts_without_someone_who_never_loads() {
    let server = Server::with(|config| {
        config.matches.loading = Duration::from_millis(600);
        config.matches.grace = Duration::from_millis(600);
    })
    .await;
    let (mut a, mut b) = (
        server.connect(&server.guest().await).await,
        server.connect(&server.guest().await).await,
    );
    a.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 2,
    })
    .await
    .unwrap();
    let code = room(&mut a, |_| true).await.code;
    b.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
    b.send(&ClientMessage::Ready { ready: true }).await.unwrap();
    room(&mut b, |room| format!("{room:?}").contains("ready: true")).await;
    a.send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut a).await.id;
    a.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    assert!(state(&mut a, |_| true).await.loading);
    assert_eq!(
        a.order(BUILD.to_vec()).await.unwrap(),
        reject::NOT_AVAILABLE as u32,
        "nobody gets a head start"
    );
    state(&mut a, |state| !state.loading).await;
    assert_eq!(ended(&mut a).await.winner_team, Some(0));
}

#[tokio::test]
async fn pausing_takes_a_vote() {
    let server = Server::start().await;
    let Duel {
        players: [mut a, mut b], ..
    } = server.duel().await;
    a.send(&ClientMessage::VotePause { pause: true }).await.unwrap();
    let vote = state(&mut b, |state| !state.votes.is_empty()).await;
    assert_eq!((vote.votes, vote.votes_needed, vote.paused), (vec![0], 2, false));
    b.send(&ClientMessage::VotePause { pause: true }).await.unwrap();
    state(&mut a, |state| state.paused).await;
    assert_eq!(a.order(BUILD.to_vec()).await.unwrap(), reject::NOT_AVAILABLE as u32);
    let tick = a.tick();
    a.listen(Duration::from_millis(400)).await.unwrap();
    assert_eq!(a.tick(), tick);
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::VotePause { pause: false }).await.unwrap();
    }
    reach(&mut a, tick + 5).await;
}

#[tokio::test]
async fn a_restart_continues_matches() {
    let mut server = Server::start().await;
    let Duel {
        id,
        sessions,
        players: [mut a, mut b],
    } = server.duel().await;
    let units = own_units(&a, 0);
    a.order(march(&units, 50_000, 50_000)).await.unwrap();
    let (at, start) = (a.tick(), a.view.clone());
    reach(&mut a, at + 30).await;
    // Commands of the very last tick must be neither lost nor repeated.
    a.command(BUILD.to_vec()).await.unwrap();
    server.stop().await;
    a.expect(|m| (*m == ServerMessage::Restarting).then_some(())).await.unwrap();
    while b.receive().await.unwrap() {}
    while a.receive().await.unwrap() {}
    let before = a.tick();
    assert!(before >= at + 30 && start != a.view);

    server.launch(Arc::new(FakeEngine)).await;
    let (mut a, room, current) = server.connect_full(&sessions[0]).await;
    assert!(room.unwrap().playing == Some(id) && current.unwrap().id == id);
    a.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    a.wait(|client| (client.number > 0).then_some(())).await.unwrap();
    assert!((before..before + 20).contains(&a.tick()), "{before} {}", a.tick());
    let mut b = server.connect(&sessions[1]).await;
    b.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    reach(&mut b, before + 30).await;
    b.send(&ClientMessage::Resign).await.unwrap();
    assert_eq!(ended(&mut a).await.winner_team, Some(0));
    verify_replay(&server, id, &sessions[0].token).await;
}

#[tokio::test]
async fn a_crash_loses_at_most_a_second() {
    let mut server = Server::with(|config| config.matches.checkpoint_ticks = 50).await;
    let Duel {
        id,
        sessions,
        players: [mut a, mut b],
    } = server.duel().await;
    for (x, tick) in [(50_000, 30), (20_000, 62), (40_000, 75)] {
        reach(&mut a, tick).await;
        let units = own_units(&a, 0);
        assert_eq!(a.order(march(&units, x, 30_000)).await.unwrap(), 0);
    }
    // A paused match writes nothing more, which makes it look exactly like one whose process died here.
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::VotePause { pause: true }).await.unwrap();
    }
    state(&mut b, |state| state.paused).await;
    let last = a.tick();
    tokio::time::sleep(Duration::from_millis(300)).await;
    let (_, checkpoint): (Uuid, i32) = sqlx::query_as("SELECT match_id, tick FROM match_checkpoints")
        .fetch_one(&server.db)
        .await
        .unwrap();
    assert!(checkpoint >= 50);

    server.launch(Arc::new(FakeEngine)).await;
    let (mut a, mut b) = (server.connect(&sessions[0]).await, server.connect(&sessions[1]).await);
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    }
    a.wait(|client| (client.number > 0).then_some(())).await.unwrap();
    assert!(a.tick() > last - 21 && a.tick() <= last + 2, "{last} {}", a.tick());
    reach(&mut a, last + 30).await;
    b.send(&ClientMessage::Resign).await.unwrap();
    ended(&mut a).await;
    verify_replay(&server, id, &sessions[0].token).await;
}

/// A module that breaks after a while, as a real one does on a trap or when its fuel runs out.
struct Fragile;

struct FragileWorld(Box<dyn Simulation>, u32);

impl Engine for Fragile {
    fn create(&self, config: &[i32]) -> Result<Option<Box<dyn Simulation>>> {
        Ok(FakeEngine
            .create(config)?
            .map(|world| Box::new(FragileWorld(world, config[1] as u32)) as _))
    }
    fn load(&self, save: &[u8]) -> Result<Option<Box<dyn Simulation>>> {
        FakeEngine.load(save)
    }
    fn version(&self) -> &str {
        "fragile"
    }
}

impl Simulation for FragileWorld {
    fn command(&mut self, player: u32, words: &[i32]) -> Result<u32> {
        self.0.command(player, words)
    }
    fn step(&mut self) -> Result<()> {
        // Seed 666 breaks, every other world is fine.
        if (666..700).contains(&self.1) {
            self.1 += 1;
        }
        if self.1 == 690 {
            return Err(std::io::Error::other("wasm trap: out of fuel").into());
        }
        self.0.step()
    }
    fn view(&mut self, viewer: u32, all_tiles: bool) -> Result<Vec<i32>> {
        self.0.view(viewer, all_tiles)
    }
    fn inspect(&mut self, viewer: u32, building: u32) -> Result<Vec<i32>> {
        self.0.inspect(viewer, building)
    }
    fn check_build(&mut self, player: u32, kind: u32, x: u32, y: u32, rotation: u32) -> Result<u32> {
        self.0.check_build(player, kind, x, y, rotation)
    }
    fn save(&mut self) -> Result<Vec<u8>> {
        self.0.save()
    }
    fn checksum(&mut self) -> Result<u64> {
        self.0.checksum()
    }
}

#[tokio::test]
async fn a_broken_match_ends_alone() {
    let mut server = Server::start().await;
    server.stop().await;
    server.launch(Arc::new(Fragile)).await;
    let Duel {
        players: [mut healthy, _other],
        ..
    } = server.duel().await;
    let mut a = server.connect(&server.guest().await).await;
    let broken = RoomSettings {
        seed: Some(666),
        ..settings()
    };
    a.send(&ClientMessage::CreateRoom {
        settings: broken,
        players: 2,
    })
    .await
    .unwrap();
    let occupant = protocol::messages::Occupant::Computer {
        personality: 0,
        difficulty: 0,
    };
    a.send(&ClientMessage::SetSlot { slot: 1, occupant }).await.unwrap();
    a.send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut a).await.id;
    a.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    let result = ended(&mut a).await;
    assert_eq!((result.reason, result.players[0].outcome), (EndReason::Failed, Outcome::Draw));
    let tick = healthy.tick();
    reach(&mut healthy, tick + 40).await;
}

#[tokio::test]
async fn nonsense_and_floods_do_no_harm() {
    let server = Server::start().await;
    let Duel {
        players: [mut a, mut b], ..
    } = server.duel().await;
    // More commands than a person can give: the surplus is answered, not applied.
    let mut last = 0;
    for _ in 0..150 {
        last = a.command(vec![command::STOP, 0, 0, 0, 0, 0]).await.unwrap();
    }
    assert_eq!(a.reply(last).await.unwrap(), THROTTLED);

    let junk = [
        vec![],
        vec![0xff],
        vec![1, 1, 200],
        vec![1, 1, 1, 6, 2, 2, 2, 2, 2, 250],
        vec![2; 1000],
    ];
    for bytes in junk {
        b.send_raw(Message::binary(bytes)).await.unwrap();
        assert_eq!(error(&mut b).await, ErrorCode::InvalidRequest);
    }
    for text in [
        "",
        "{",
        "[]",
        r#"{"type":"ready","ready":true,"extra":1}"#,
        r#"{"type":"kick","user":"me"}"#,
    ] {
        b.send_raw(Message::text(text)).await.unwrap();
        assert_eq!(error(&mut b).await, ErrorCode::InvalidRequest);
    }
    // Numbers far outside the map, and unit ids that never existed.
    for words in [
        march(&[i32::MIN, i32::MAX, 0, -1], i32::MAX, i32::MIN),
        vec![command::BUILD, i32::MIN, i32::MAX, i32::MIN, -1, 0],
        vec![command::DIPLOMACY, 9999, -9999, i32::MIN, 0, 0],
    ] {
        assert_ne!(b.order(words).await.unwrap(), 0);
    }
    b.frame(&ClientFrame::CheckBuild {
        seq: 900,
        kind: u32::MAX,
        x: u32::MAX,
        y: 0,
        rotation: 9,
    })
    .await
    .unwrap();
    assert_eq!(b.reply(900).await.unwrap(), reject::OFF_MAP as u32);
    b.frame(&ClientFrame::Ack { view: u32::MAX }).await.unwrap();
    let tick = b.tick();
    reach(&mut b, tick + 10).await;

    // A frame above the limit, and then endless nonsense, end the connection.
    a.send_raw(Message::binary(vec![1; 40_000])).await.unwrap();
    while a.receive().await.unwrap() {}
    for _ in 0..40 {
        let _ = b.send_raw(Message::binary(vec![0xff])).await;
    }
    while b.receive().await.unwrap_or(false) {}
}

#[tokio::test]
async fn a_slow_connection_gets_fewer_views_but_every_reply() {
    let server = Server::start().await;
    let Duel {
        players: [mut a, mut b], ..
    } = server.duel().await;
    a.acknowledge = false;
    let stalled = a.number;
    a.listen(Duration::from_millis(1500)).await.unwrap();
    let sent = a.number - stalled;
    assert!(sent <= 12, "{sent} views were sent into a stall");
    a.listen(Duration::from_millis(300)).await.unwrap();
    assert_eq!(a.number - stalled, sent, "no more views");
    let units = own_units(&a, 0);
    assert_eq!(a.order(march(&units, 9000, 9000)).await.unwrap(), 0, "commands still work");
    a.acknowledge = true;
    a.frame(&ClientFrame::Ack { view: a.number }).await.unwrap();
    let tick = a.tick();
    reach(&mut b, tick + 40).await;
    reach(&mut a, tick + 40).await;
}

#[tokio::test]
async fn spectators_watch_late_and_silently() {
    let server = Server::start().await;
    let Duel {
        id,
        players: [mut a, mut b],
        ..
    } = server.duel().await;
    let live: Vec<LiveMatch> = server
        .http
        .get(server.at("/api/matches"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(live[0].id, id);
    let mut watcher = server.connect(&server.guest().await).await;
    watcher.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    let joined = |m: &ServerMessage| {
        if let ServerMessage::MatchJoined { info, delay } = m {
            Some((info.you, *delay))
        } else {
            None
        }
    };
    assert_eq!(watcher.expect(joined).await.unwrap(), (None, 1));
    watcher.wait(|client| (client.number > 3).then_some(())).await.unwrap();
    let seen = watcher.tick();
    a.wait(|client| (client.tick() >= seen + 15).then_some(())).await.unwrap();
    let owners: std::collections::BTreeSet<u8> = watcher.units().into_iter().map(|(_, owner)| owner).collect();
    assert_eq!(owners.len(), 2, "spectators see both sides");

    watcher
        .send(&ClientMessage::Chat {
            channel: Channel::Match,
            text: "behind you".into(),
        })
        .await
        .unwrap();
    assert_eq!(error(&mut watcher).await, ErrorCode::Forbidden);
    watcher.command(vec![command::SURRENDER, 0, 0, 0, 0, 0]).await.unwrap();
    watcher.send(&ClientMessage::Resign).await.unwrap();
    assert_eq!(error(&mut watcher).await, ErrorCode::NotFound);
    b.send(&ClientMessage::Resign).await.unwrap();
    assert_eq!(ended(&mut watcher).await.winner_team, Some(0));
    assert_eq!(watcher.view[view_header::WINNER_TEAM], 0);
}

#[tokio::test]
async fn private_matches_cannot_be_watched_by_strangers() {
    let server = Server::start().await;
    let mut host = server.connect(&server.guest().await).await;
    host.send(&ClientMessage::CreateRoom {
        settings: RoomSettings {
            public: false,
            ..settings()
        },
        players: 2,
    })
    .await
    .unwrap();
    let occupant = protocol::messages::Occupant::Computer {
        personality: 0,
        difficulty: 0,
    };
    host.send(&ClientMessage::SetSlot { slot: 1, occupant }).await.unwrap();
    host.send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut host).await.id;
    let mut stranger = server.connect(&server.guest().await).await;
    stranger.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    assert_eq!(error(&mut stranger).await, ErrorCode::NotFound);
}

#[tokio::test]
async fn ten_players_share_a_match() {
    let server = Server::start().await;
    let mut clients = Vec::new();
    for _ in 0..MAX_SLOTS {
        clients.push(server.connect(&server.guest().await).await);
    }
    let big = RoomSettings { size: 128, ..settings() };
    clients[0]
        .send(&ClientMessage::CreateRoom {
            settings: big,
            players: MAX_SLOTS as u8,
        })
        .await
        .unwrap();
    let code = room(&mut clients[0], |_| true).await.code;
    for client in &mut clients[1..] {
        client
            .send(&ClientMessage::JoinRoom {
                code: code.clone(),
                spectate: false,
            })
            .await
            .unwrap();
        client.send(&ClientMessage::Ready { ready: true }).await.unwrap();
    }
    room(&mut clients[0], |room| {
        format!("{room:?}").matches("ready: true").count() == MAX_SLOTS - 1
    })
    .await;
    clients[0].send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut clients[0]).await.id;
    for client in &mut clients {
        client.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    }
    for client in &mut clients {
        reach(client, 20).await;
    }
    let players: Vec<usize> = clients.iter().map(|client| client.units().len()).collect();
    assert_eq!(players, [12; MAX_SLOTS]);
}
