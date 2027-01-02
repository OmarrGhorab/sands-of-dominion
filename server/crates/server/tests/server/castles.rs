//! Two people in one castle: a vizier and a general.
use crate::{
    common::{Server, error, found, room, settings, settled},
    matches::{BUILD, ended, march, own_units, reach, state, verify_replay},
};
use loadtest::Client;
use protocol::{
    api::{HistoryEntry, Session},
    generated::{command, reject, view_header},
    messages::{Call, Channel, ClientMessage, ErrorCode, MatchState, Occupant, Office, Outcome, ServerMessage, Spot},
};
use std::time::Duration;
use uuid::Uuid;

const OTHER_OFFICE: u32 = reject::OTHER_OFFICE as u32;
const SURRENDER: [i32; 6] = [command::SURRENDER, 0, 0, 0, 0, 0];

struct Shared {
    server: Server,
    id: Uuid,
    /// The general, whose castle it is, and the vizier.
    sessions: [Session; 2],
    players: [Client; 2],
}

/// A castle with two rulers against the computer, both of them playing.
async fn shared(grace: Duration) -> Shared {
    let server = Server::with(|config| config.matches.grace = grace).await;
    let sessions = [server.account("Salma").await, server.account("Tariq").await];
    let (mut a, mut b) = (server.connect(&sessions[0]).await, server.connect(&sessions[1]).await);
    let players = 2;
    let settings = settings();
    a.send(&ClientMessage::CreateRoom { settings, players }).await.unwrap();
    let code = room(&mut a, |_| true).await.code;
    let occupant = Occupant::Computer {
        personality: 0,
        difficulty: 0,
    };
    a.send(&ClientMessage::SetSlot { slot: 1, occupant }).await.unwrap();
    a.send(&ClientMessage::ShareCastle { shared: true }).await.unwrap();
    a.send(&ClientMessage::Start).await.unwrap();
    assert_eq!(
        error(&mut a).await,
        ErrorCode::NotReady,
        "a castle waits for its second ruler"
    );
    b.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
    let joined = room(&mut b, |_| true).await;
    assert_eq!(joined.slots[0].partner.user(), Some(sessions[1].profile.id));
    assert_eq!(joined.slots[0].office, Office::General);
    b.send(&ClientMessage::Ready { ready: true }).await.unwrap();
    room(&mut a, |room| {
        matches!(room.slots[0].partner, Occupant::Human { ready: true, .. })
    })
    .await;
    a.send(&ClientMessage::Start).await.unwrap();
    let info = found(&mut a).await;
    let theirs = found(&mut b).await;
    assert_eq!((info.you, theirs.you, info.players.len()), (Some(0), Some(0), 2));
    assert_eq!(theirs.players[0].partner.as_ref().map(|one| one.name.as_str()), Some("Tariq"));
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
    }
    for client in [&mut a, &mut b] {
        client.wait(|client| (client.tick() > 0).then_some(())).await.unwrap();
    }
    Shared {
        server,
        id: info.id,
        sessions,
        players: [a, b],
    }
}

fn nobody_away(state: &MatchState) -> bool {
    !state.loading && state.away.is_empty()
}

async fn called(client: &mut Client) -> (Call, Option<Spot>) {
    let heard = |message: &ServerMessage| match message {
        ServerMessage::Call { call, spot } => Some((*call, *spot)),
        _ => None,
    };
    client.expect(heard).await.unwrap()
}

async fn history(server: &Server, session: &Session) -> Vec<HistoryEntry> {
    let url = server.at(&format!("/api/players/{}/matches", session.profile.id));
    loadtest::get(&server.http, &url, &session.token).await.unwrap()
}

#[tokio::test]
async fn each_ruler_gives_the_orders_of_their_office() {
    let Shared {
        server,
        id,
        sessions,
        players: [mut a, mut b],
    } = shared(Duration::from_secs(60)).await;
    let units = own_units(&a, 0);
    assert!(!units.is_empty() && units == own_units(&b, 0), "both see the same castle");
    let away = march(&units, 20_000, 20_000);
    assert_eq!(
        b.order(away.clone()).await.unwrap(),
        OTHER_OFFICE,
        "the vizier leads no soldiers"
    );
    assert_eq!(
        a.order(BUILD.to_vec()).await.unwrap(),
        OTHER_OFFICE,
        "the general builds no houses"
    );
    assert_eq!(a.order(away).await.unwrap(), 0);
    assert_eq!(b.order(BUILD.to_vec()).await.unwrap(), 0);

    let text = "the gate is open".to_owned();
    let channel = Channel::Team;
    a.send(&ClientMessage::Chat { channel, text }).await.unwrap();
    let heard = |m: &ServerMessage| match m {
        ServerMessage::Chat { from, text, .. } => Some((from.name.clone(), text.clone())),
        _ => None,
    };
    assert_eq!(
        b.expect(heard).await.unwrap(),
        ("Salma".to_owned(), "the gate is open".to_owned())
    );
    let (call, spot) = (Call::Defend, Some(Spot { x: 20_000, y: 9_000 }));
    b.send(&ClientMessage::Call { call, spot }).await.unwrap();
    assert_eq!(called(&mut a).await, (call, spot));
    let (call, spot) = (Call::Yes, None);
    a.send(&ClientMessage::Call { call, spot }).await.unwrap();
    assert_eq!(called(&mut b).await, (call, spot));
    let spot = Some(Spot { x: 20_000, y: u32::MAX });
    a.send(&ClientMessage::Call { call, spot }).await.unwrap();
    assert_eq!(error(&mut a).await, ErrorCode::InvalidRequest, "a place beyond the map");

    // The first one to go leaves the castle to the other, the last one gives it up.
    assert_eq!(a.order(SURRENDER.to_vec()).await.unwrap(), 0);
    state(&mut b, |state| state.left == [sessions[0].profile.id]).await;
    assert_eq!(a.order(march(&units, 1024, 1024)).await.unwrap(), reject::DEFEATED as u32);
    assert_eq!(
        b.order(march(&units, 9000, 9000)).await.unwrap(),
        0,
        "the vizier leads the soldiers now"
    );
    let tick = b.tick();
    reach(&mut b, tick + 210).await;
    assert_eq!(b.view[view_header::WINNER_TEAM], 255, "the realm still stands");
    b.send(&ClientMessage::Call { call, spot: None }).await.unwrap();
    assert_eq!(error(&mut b).await, ErrorCode::NotFound, "nobody is left to hear it");
    assert_eq!(b.order(SURRENDER.to_vec()).await.unwrap(), 0);
    assert_eq!(ended(&mut b).await.players[0].outcome, Outcome::Defeat);
    for client in [&mut a, &mut b] {
        assert_eq!(settled(client).await.0.outcome, Outcome::Defeat);
    }
    for session in &sessions {
        let games = history(&server, session).await;
        assert!(games.len() == 1 && games[0].id == id && games[0].outcome == Outcome::Defeat);
        // Orders that were refused for the office are not in it, so it plays without knowing who shared what.
        verify_replay(&server, id, &session.token).await;
    }
}

#[tokio::test]
async fn whoever_is_alone_holds_both_offices() {
    let Shared {
        server,
        id,
        sessions,
        players: [mut a, b],
    } = shared(Duration::from_millis(500)).await;
    drop(b);
    let gone = state(&mut a, |state| !state.away.is_empty()).await;
    assert_eq!(gone.away, [sessions[1].profile.id]);
    assert!(gone.left.is_empty());
    assert!(gone.missing.is_empty(), "a castle with a ruler does not forfeit");
    assert_eq!(a.order(BUILD.to_vec()).await.unwrap(), 0);
    tokio::time::sleep(Duration::from_millis(700)).await;

    let (mut b, _, current) = server.connect_full(&sessions[1]).await;
    assert_eq!(current.map(|info| (info.id, info.you)), Some((id, Some(0))));
    b.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    b.wait(|client| (client.number > 0).then_some(())).await.unwrap();
    assert_eq!(b.view[view_header::TILES], 64 * 64, "every tile again");
    state(&mut a, nobody_away).await;
    assert_eq!(a.order(BUILD.to_vec()).await.unwrap(), OTHER_OFFICE, "handed back");

    drop(a);
    state(&mut b, |state| state.away == [sessions[0].profile.id]).await;
    let units = own_units(&b, 0);
    assert_eq!(b.order(march(&units, 9000, 9000)).await.unwrap(), 0);
}

#[tokio::test]
async fn a_castle_that_both_leave_is_lost() {
    let Shared {
        server,
        sessions,
        players: [a, b],
        ..
    } = shared(Duration::from_millis(500)).await;
    drop((a, b));
    for session in &sessions {
        for _ in 0..100 {
            if !history(&server, session).await.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        assert_eq!(history(&server, session).await[0].outcome, Outcome::Defeat);
    }
}
