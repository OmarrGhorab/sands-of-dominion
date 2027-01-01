//! Places, ratings and rewards. Matches of the length that earns something are settled directly, without playing them.
use crate::common::{Server, error, found, room, settings, settled};
use loadtest::Client;
use protocol::{
    api::{Leaderboard, PlayerPage, Profile, Session, Week},
    messages::{ClientMessage, EndReason, ErrorCode, Mode, Outcome, Person, ServerMessage},
};
use reqwest::StatusCode;
use serde_json::{Value, json};
use server::{
    game::{
        Setup,
        settlement::{Ending, Settlement, Standing, current_rating, settle},
    },
    generated::{BANNERS, RANKED_PLACEMENT_MATCHES, TITLES},
    hub::room::matchmade,
    progression::{Unlock, level},
};
use simulation_host::fake::FakeEngine;
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

const MINUTE: u32 = 60 * 20;

/// Stores a match that runs, as the server does.
async fn begin(server: &Server, setup: &Setup) {
    let info = &setup.info;
    sqlx::query("INSERT INTO matches (id, server, mode, ranked, config, engine, setup, map) VALUES ($1, 'test', $2, $3, '{}', '', '{}', 0)")
        .bind(info.id)
        .bind(info.mode.name())
        .bind(info.ranked)
        .execute(&server.db)
        .await
        .unwrap();
    for player in &info.players {
        let start = current_rating(&server.db, player.user.unwrap(), info.mode).await.unwrap();
        sqlx::query(
            "INSERT INTO match_players (match_id, slot, user_id, computer, team, color, start_rating, start_deviation)
             VALUES ($1, $2, $3, false, $4, 0, $5, $6)",
        )
        .bind(info.id)
        .bind(i16::from(player.slot))
        .bind(player.user)
        .bind(i16::from(player.team))
        .bind(start.rating)
        .bind(start.deviation)
        .execute(&server.db)
        .await
        .unwrap();
    }
}

fn standing(slot: u8, place: u8) -> Standing {
    Standing {
        slot,
        place,
        score: 1000,
        kills: 90,
        losses: 10,
        buildings_lost: 1,
        conquests: (place == 1).into(),
    }
}

/// The places in order of the slots. `fallen` are reported, the others are still fighting.
fn ending(minutes: u32, places: &[u8], fallen: &[u8]) -> Ending {
    Ending {
        reason: EndReason::Conquest,
        winner_team: None,
        ticks: minutes * MINUTE,
        places: places.to_vec(),
        standings: fallen
            .iter()
            .map(|slot| standing(*slot, places[usize::from(*slot)]))
            .collect(),
    }
}

async fn apply(server: &Server, setup: &Setup, ending: &Ending) -> Vec<Settlement> {
    let mut tx = server.db.begin().await.unwrap();
    let settled = settle(&mut tx, setup, ending).await.unwrap();
    tx.commit().await.unwrap();
    settled
}

async fn accounts(server: &Server, count: usize) -> Vec<Session> {
    let mut sessions = Vec::new();
    for i in 0..count {
        sessions.push(server.account(&format!("Lord {i}")).await);
    }
    sessions
}

fn people(sessions: &[Session]) -> Vec<Person> {
    let person = |session: &Session| Person {
        id: session.profile.id,
        name: session.profile.name.clone(),
        look: session.profile.look.clone(),
    };
    sessions.iter().map(person).collect()
}

async fn change_profile(server: &Server, session: &Session, change: Value) -> reqwest::Response {
    let request = server
        .http
        .patch(server.at("/api/me"))
        .bearer_auth(&session.token)
        .json(&change);
    request.send().await.unwrap()
}

async fn board(server: &Server) -> Leaderboard {
    loadtest::get(&server.http, &server.at("/api/leaderboard?mode=ffa"), "")
        .await
        .unwrap()
}

#[tokio::test]
async fn ten_realms_are_rated_by_how_long_they_stood() {
    let server = Server::start().await;
    let sessions = accounts(&server, 10).await;
    let mut clients = Vec::new();
    for session in &sessions {
        let mut client = server.connect(session).await;
        let queue = ClientMessage::JoinQueue {
            mode: Mode::FreeForAll,
            ranked: true,
        };
        client.send(&queue).await.unwrap();
        clients.push(client);
    }
    let mut seats: Vec<(u8, Client)> = Vec::new();
    for mut client in clients {
        let info = found(&mut client).await;
        assert!(info.ranked && info.players.len() == 10);
        client.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
        seats.push((info.you.unwrap(), client));
    }
    for (_, client) in &mut seats {
        client.wait(|client| (client.tick() > 0).then_some(())).await.unwrap();
    }
    let mut ratings = Vec::new();
    for place in (2..=10).rev() {
        let (slot, client) = &mut seats[place - 1];
        client.send(&ClientMessage::Resign).await.unwrap();
        let (result, reward) = settled(client).await;
        assert_eq!(
            (result.slot, usize::from(result.place), result.outcome),
            (*slot, place, Outcome::Defeat)
        );
        assert_eq!(reward.ranked_games, 1);
        ratings.push(result.rating.unwrap().after);
        if place == 10 {
            // Free for the next match, while this one goes on.
            let next = ClientMessage::JoinQueue {
                mode: Mode::OneVsOne,
                ranked: true,
            };
            client.send(&next).await.unwrap();
            let queue = |message: &ServerMessage| match message {
                ServerMessage::Queue {
                    mode: Mode::OneVsOne,
                    players,
                    needed,
                    ..
                } => Some((*players, *needed)),
                _ => None,
            };
            assert_eq!(client.expect(queue).await.unwrap(), (1, 2));
        }
    }
    let (winner, _) = settled(&mut seats[0].1).await;
    ratings.push(winner.rating.unwrap().after);
    assert_eq!((winner.place, winner.outcome), (1, Outcome::Victory));
    assert!(ratings.is_sorted_by(|a, b| a < b), "{ratings:?}");
    assert!(ratings[0] < 1400 && ratings[9] > 1600, "{ratings:?}");
    let ended = |message: &ServerMessage| match message {
        ServerMessage::MatchEnded { result, .. } => Some(result.clone()),
        _ => None,
    };
    let result = seats[0].1.expect(ended).await.unwrap();
    let mut places: Vec<u8> = result.players.iter().map(|player| player.place).collect();
    places.sort_unstable();
    assert_eq!(places, (1..=10).collect::<Vec<u8>>());
    assert!(result.players.iter().all(|player| player.rating.is_some()));
    assert!(board(&server).await.entries.is_empty(), "nobody is placed after one match");
}

#[tokio::test]
async fn a_settled_player_stays_settled() {
    let server = Server::start().await;
    let sessions = accounts(&server, 4).await;
    let setup = matchmade(Mode::FreeForAll, true, people(&sessions));
    begin(&server, &setup).await;
    let fallen = ending(30, &[0, 0, 0, 4], &[3]);
    let first = apply(&server, &setup, &fallen).await;
    assert_eq!((first.len(), first[0].user), (1, sessions[3].profile.id));
    assert!(first[0].result.rating.unwrap().after < 1500);
    // 30 minutes, no rival outlasted.
    assert_eq!(first[0].reward.experience, 300);
    // After a crash the match reports the same player again.
    assert!(apply(&server, &setup, &fallen).await.is_empty());
    let rest = apply(&server, &setup, &ending(40, &[1, 3, 2, 4], &[0, 1, 2, 3])).await;
    let users: Vec<Uuid> = rest.iter().map(|settlement| settlement.user).collect();
    assert_eq!(users, [0, 1, 2].map(|i| sessions[i].profile.id));
    assert_eq!(rest[0].reward.experience, 400 + 300 + 50);
    let page: PlayerPage = loadtest::get(
        &server.http,
        &server.at(&format!("/api/players/{}", sessions[3].profile.id)),
        &sessions[0].token,
    )
    .await
    .unwrap();
    assert_eq!(
        (page.statistics.matches, page.ratings[0].games, page.ratings[0].rank),
        (1, 1, None)
    );
}

#[tokio::test]
async fn a_failed_match_changes_nothing() {
    let server = Server::start().await;
    let sessions = accounts(&server, 4).await;
    let setup = matchmade(Mode::FreeForAll, true, people(&sessions));
    begin(&server, &setup).await;
    assert!(apply(&server, &setup, &Ending::failed(50 * MINUTE, &setup)).await.is_empty());
    let rated: i64 = sqlx::query_scalar("SELECT count(*) FROM rankings")
        .fetch_one(&server.db)
        .await
        .unwrap();
    assert_eq!(rated, 0);
}

#[tokio::test]
async fn a_week_of_victories_opens_rewards_and_then_runs_dry() {
    let server = Server::start().await;
    let sessions = accounts(&server, 10).await;
    let (winner, loser) = (&sessions[0], &sessions[9]);
    let week: Week = loadtest::get(&server.http, &server.at("/api/me/missions"), &winner.token)
        .await
        .unwrap();
    assert!(week.missions.len() == 3 && week.missions.iter().all(|mission| mission.progress == 0));
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    assert!((now..=now + 7 * 24 * 3600 * 1000).contains(&week.renews));

    // Everybody has the plain banner. The others have to be earned.
    let locked = BANNERS.iter().position(|unlock| matches!(unlock, Unlock::Weeks(1))).unwrap();
    assert_eq!(
        change_profile(&server, winner, json!({ "banner": 1, "avatar": 2 }))
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        change_profile(&server, winner, json!({ "banner": locked })).await.status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        change_profile(&server, winner, json!({ "title": "sultan" })).await.status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        change_profile(&server, winner, json!({ "avatar": 99 })).await.status(),
        StatusCode::BAD_REQUEST
    );

    let mut gains = Vec::new();
    let mut rewards = Vec::new();
    for game in 1..=12 {
        let setup = matchmade(Mode::FreeForAll, true, people(&sessions));
        begin(&server, &setup).await;
        let places: Vec<u8> = (1..=10).collect();
        let settled = apply(&server, &setup, &ending(40, &places, &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9])).await;
        let change = settled[0].result.rating.unwrap();
        gains.push(change.after - change.before);
        rewards.push(settled[0].reward.clone());
        assert_eq!(settled[0].reward.ranked_games, game);
        let placed = if game < RANKED_PLACEMENT_MATCHES { 0 } else { 10 };
        assert_eq!(board(&server).await.entries.len(), placed);
    }
    assert!(gains[0] > 100 && gains[2] > 0, "{gains:?}");
    assert!(
        gains[8..].iter().all(|gain| gain.abs() <= 1),
        "the same nine rivals give nothing more: {gains:?}"
    );

    let full: Vec<_> = rewards.iter().filter(|reward| reward.full_week).collect();
    assert_eq!(full.len(), 1, "once a week");
    assert!(full[0].banners.contains(&(locked as i16)) && full[0].achievements.contains(&"online_full_week".into()));
    assert!(rewards.last().unwrap().missions.is_empty(), "finished missions stand still");
    for pair in rewards.windows(2) {
        assert_eq!(pair[0].after, pair[1].before);
    }
    let after = rewards.last().unwrap().after;
    let titles: Vec<&String> = rewards.iter().flat_map(|reward| &reward.titles).collect();
    let (title, _) = TITLES.iter().find(|(_, unlock)| *unlock == Unlock::Level(3)).unwrap();
    assert!(level(after) >= 3 && titles.contains(&&(*title).to_owned()));

    let response = change_profile(&server, winner, json!({ "banner": locked, "title": title })).await;
    let profile: Profile = response.json().await.unwrap();
    assert_eq!(
        (profile.look.banner, profile.look.title.as_str(), profile.experience),
        (locked as i16, *title, after)
    );
    let entries = board(&server).await.entries;
    assert_eq!((entries[0].id, entries[0].look.title.as_str()), (winner.profile.id, *title));
    assert_eq!((entries[9].id, entries[9].rank), (loser.profile.id, 10));
    let url = server.at(&format!("/api/players/{}", winner.profile.id));
    let page: PlayerPage = loadtest::get(&server.http, &url, &loser.token).await.unwrap();
    assert_eq!((page.full_weeks, page.ratings[0].rank), (1, Some(1)));
    assert!(page.peak.unwrap() >= page.ratings[0].rating);
}

#[tokio::test]
async fn a_new_season_starts_closer_together_and_keeps_rewards() {
    let mut server = Server::start().await;
    let sessions = accounts(&server, 2).await;
    for session in &sessions {
        sqlx::query("INSERT INTO rankings VALUES (1, '1v1', $1, 1900, 60, 0.06, 40, 30, 1950)")
            .bind(session.profile.id)
            .execute(&server.db)
            .await
            .unwrap();
    }
    sqlx::query("UPDATE seasons SET starts_at = now() - interval '91 days'")
        .execute(&server.db)
        .await
        .unwrap();
    server.stop().await;
    server.launch(Arc::new(FakeEngine)).await;
    let url = server.at("/api/leaderboard?mode=1v1");
    let mut board: Leaderboard = loadtest::get(&server.http, &url, "").await.unwrap();
    for _ in 0..100 {
        if board.season == 2 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
        board = loadtest::get(&server.http, &url, "").await.unwrap();
    }
    assert!(board.season == 2 && board.entries.is_empty());
    let rating = current_rating(&server.db, sessions[0].profile.id, Mode::OneVsOne)
        .await
        .unwrap();
    assert_eq!((rating.rating, rating.deviation), (1700.0, 160.0));
    let emir = BANNERS.iter().position(|unlock| *unlock == Unlock::Tier(4)).unwrap();
    let session: Session = {
        let body = json!({ "login": sessions[0].profile.name, "password": "correct horse" });
        let request = server.http.post(server.at("/api/auth/sign-in")).json(&body);
        request.send().await.unwrap().json().await.unwrap()
    };
    assert_eq!(
        change_profile(&server, &session, json!({ "banner": emir })).await.status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn the_fallen_are_free_after_a_restart() {
    let mut server = Server::start().await;
    let sessions = [server.guest().await, server.guest().await, server.guest().await];
    let mut clients = Vec::new();
    for session in &sessions {
        clients.push(server.connect(session).await);
    }
    let create = ClientMessage::CreateRoom {
        settings: settings(),
        players: 3,
    };
    clients[0].send(&create).await.unwrap();
    let code = room(&mut clients[0], |_| true).await.code;
    for client in &mut clients[1..] {
        let code = code.clone();
        client.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
        client.send(&ClientMessage::Ready { ready: true }).await.unwrap();
    }
    room(&mut clients[0], |room| {
        format!("{room:?}").matches("ready: true").count() == 2
    })
    .await;
    clients[0].send(&ClientMessage::Start).await.unwrap();
    let id = found(&mut clients[0]).await.id;
    for client in &mut clients {
        client.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    }
    for client in &mut clients {
        client.wait(|client| (client.tick() > 0).then_some(())).await.unwrap();
    }
    clients[2].send(&ClientMessage::Resign).await.unwrap();
    assert_eq!(settled(&mut clients[2]).await.0.place, 3);
    server.stop().await;
    server.launch(Arc::new(FakeEngine)).await;

    // The other two go on without waiting for the third, who may already play elsewhere.
    let (mut a, mut b) = (server.connect(&sessions[0]).await, server.connect(&sessions[1]).await);
    for client in [&mut a, &mut b] {
        client.send(&ClientMessage::JoinMatch { id }).await.unwrap();
    }
    let start = a.wait(|client| (client.number > 0).then(|| client.tick())).await.unwrap();
    a.wait(|client| (client.tick() > start + 5).then_some(())).await.unwrap();
    let (mut c, _, current) = server.connect_full(&sessions[2]).await;
    assert!(current.is_none());
    c.send(&ClientMessage::LeaveRoom).await.unwrap();
    c.send(&create).await.unwrap();
    room(&mut c, |room| room.playing.is_none()).await;
    a.send(&create).await.unwrap();
    assert_eq!(error(&mut a).await, ErrorCode::AlreadyPlaying);
}
