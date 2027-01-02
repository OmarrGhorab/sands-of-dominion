use crate::common::{Server, error, found, room, settings, settled};
use protocol::api::{Friend, RoomSummary};
use protocol::messages::{Channel, ClientMessage, ErrorCode, LeftReason, Mode, Occupant, RoomSettings, ServerMessage};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

fn chat(channel: Channel, text: &str) -> ClientMessage {
    ClientMessage::Chat {
        channel,
        text: text.into(),
    }
}

fn lines(messages: &[ServerMessage]) -> Vec<&str> {
    messages
        .iter()
        .filter_map(|m| {
            if let ServerMessage::Chat { text, .. } = m {
                Some(text.as_str())
            } else {
                None
            }
        })
        .collect()
}

#[tokio::test]
async fn a_private_room_is_found_only_by_its_code() {
    let server = Server::start().await;
    let (a, b) = (server.guest().await, server.guest().await);
    let (mut host, mut guest) = (server.connect(&a).await, server.connect(&b).await);
    let private = RoomSettings {
        public: false,
        ..settings()
    };
    host.send(&ClientMessage::CreateRoom {
        settings: private.clone(),
        players: 2,
    })
    .await
    .unwrap();
    let code = room(&mut host, |_| true).await.code;
    let list = async || {
        server
            .http
            .get(server.at("/api/rooms"))
            .send()
            .await
            .unwrap()
            .json::<Vec<RoomSummary>>()
            .await
            .unwrap()
    };
    assert!(list().await.is_empty());

    guest
        .send(&ClientMessage::JoinRoom {
            code: "NOSUCH".into(),
            spectate: false,
        })
        .await
        .unwrap();
    assert_eq!(error(&mut guest).await, ErrorCode::NotFound);
    guest
        .send(&ClientMessage::JoinRoom {
            code: code.to_lowercase(),
            spectate: false,
        })
        .await
        .unwrap();
    room(&mut guest, |room| room.code == code).await;

    host.send(&ClientMessage::UpdateRoom {
        settings: RoomSettings { public: true, ..private },
    })
    .await
    .unwrap();
    room(&mut guest, |room| room.settings.public).await;
    let rooms = list().await;
    assert_eq!((rooms[0].players, rooms[0].slots, &rooms[0].host), (2, 2, &a.profile.name));

    guest.send(&ClientMessage::Start).await.unwrap();
    assert_eq!(error(&mut guest).await, ErrorCode::Forbidden);
    host.send(&ClientMessage::Kick { user: b.profile.id }).await.unwrap();
    let kicked = guest
        .expect(|m| {
            if let ServerMessage::RoomLeft { reason } = m {
                Some(*reason)
            } else {
                None
            }
        })
        .await;
    assert_eq!(kicked.unwrap(), LeftReason::Kicked);
}

#[tokio::test]
async fn a_person_can_play_the_computer() {
    let server = Server::start().await;
    let mut host = server.connect(&server.guest().await).await;
    host.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 4,
    })
    .await
    .unwrap();
    host.send(&ClientMessage::Start).await.unwrap();
    assert_eq!(error(&mut host).await, ErrorCode::NotReady);
    for slot in 1..4 {
        let occupant = Occupant::Computer {
            personality: slot,
            difficulty: 1,
        };
        host.send(&ClientMessage::SetSlot { slot, occupant }).await.unwrap();
    }
    host.send(&ClientMessage::Start).await.unwrap();
    let info = found(&mut host).await;
    assert_eq!((info.players.len(), info.you, info.players[3].personality), (4, Some(0), 3));
    assert!(info.players[1].user.is_none());
}

#[tokio::test]
async fn a_full_server_says_so_and_the_room_stays() {
    let server = Server::with(|config| config.matches.max_matches = 1).await;
    let mut first = server.connect(&server.guest().await).await;
    let mut second = server.connect(&server.guest().await).await;
    for host in [&mut first, &mut second] {
        let room = ClientMessage::CreateRoom {
            settings: settings(),
            players: 2,
        };
        host.send(&room).await.unwrap();
        let occupant = Occupant::Computer {
            personality: 1,
            difficulty: 1,
        };
        host.send(&ClientMessage::SetSlot { slot: 1, occupant }).await.unwrap();
    }
    first.send(&ClientMessage::Start).await.unwrap();
    found(&mut first).await;
    second.send(&ClientMessage::Start).await.unwrap();
    assert_eq!(error(&mut second).await, ErrorCode::ServerFull);

    first.send(&ClientMessage::Resign).await.unwrap();
    let mut left = Ok(());
    for _ in 0..15 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        second.send(&ClientMessage::Start).await.unwrap();
        let answer = |message: &ServerMessage| match message {
            ServerMessage::MatchFound { .. } => Some(Ok(())),
            ServerMessage::Error { code, .. } => Some(Err(*code)),
            _ => None,
        };
        left = second.expect(answer).await.unwrap();
        if left.is_ok() {
            break;
        }
    }
    assert_eq!(left, Ok(()), "the place of a finished match is free again");
}

#[tokio::test]
async fn chat_is_limited_and_respects_blocks() {
    let server = Server::with(|config| config.limit_scale = 5).await;
    let (a, b) = (server.guest().await, server.guest().await);
    let (mut host, mut guest) = (server.connect(&a).await, server.connect(&b).await);
    host.send(&chat(Channel::Room, "hello?")).await.unwrap();
    assert_eq!(error(&mut host).await, ErrorCode::NotFound, "no room, no room chat");
    host.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 2,
    })
    .await
    .unwrap();
    let code = room(&mut host, |_| true).await.code;
    guest.send(&ClientMessage::JoinRoom { code, spectate: true }).await.unwrap();
    room(&mut guest, |_| true).await;

    guest.send(&chat(Channel::Room, " مرحبا \u{7} ")).await.unwrap();
    guest.send(&chat(Channel::Room, &"x".repeat(201))).await.unwrap();
    assert_eq!(error(&mut guest).await, ErrorCode::InvalidRequest);
    assert_eq!(lines(&host.listen(Duration::from_millis(300)).await.unwrap()), ["مرحبا"]);

    let block = server
        .http
        .put(server.at(&format!("/api/me/blocks/{}", b.profile.id)))
        .bearer_auth(&a.token);
    assert!(block.send().await.unwrap().status().is_success());
    guest.send(&chat(Channel::Room, "still there?")).await.unwrap();
    assert!(lines(&host.listen(Duration::from_millis(300)).await.unwrap()).is_empty());
    for _ in 0..30 {
        guest.send(&chat(Channel::Room, "spam")).await.unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(error(&mut guest).await, ErrorCode::TooManyRequests);
}

#[tokio::test]
async fn ranked_queue_matches_rates_and_ranks() {
    let server = Server::start().await;
    let mut lost = server.connect(&server.guest().await).await;
    lost.send(&ClientMessage::JoinQueue {
        mode: Mode::OneVsOne,
        ranked: true,
    })
    .await
    .unwrap();
    assert_eq!(error(&mut lost).await, ErrorCode::Forbidden, "ranked needs an account");

    let sessions = [server.account("Winner").await, server.account("Loser").await];
    let mut players = [server.connect(&sessions[0]).await, server.connect(&sessions[1]).await];
    for player in &mut players {
        player
            .send(&ClientMessage::JoinQueue {
                mode: Mode::OneVsOne,
                ranked: true,
            })
            .await
            .unwrap();
    }
    let info = found(&mut players[0]).await;
    assert!(info.ranked && info.mode == Mode::OneVsOne);
    assert_eq!(found(&mut players[1]).await.id, info.id);
    for player in &mut players {
        player.send(&ClientMessage::JoinMatch { id: info.id }).await.unwrap();
    }
    players[1].wait(|client| (client.tick() > 5).then_some(())).await.unwrap();
    players[1].send(&ClientMessage::Resign).await.unwrap();
    let ended = |m: &ServerMessage| {
        if let ServerMessage::MatchEnded { result, .. } = m {
            Some(result.clone())
        } else {
            None
        }
    };
    let (own, reward) = settled(&mut players[0]).await;
    assert_eq!(reward.achievements, ["online_first_victory", "online_ranked_debut"]);
    assert_eq!((reward.ranked_games, reward.experience), (1, 0), "a minute is no match");
    let result = players[0].expect(ended).await.unwrap();
    assert_eq!(result.players[usize::from(info.you.unwrap())], own);
    let change = |slot: Option<u8>| result.players[usize::from(slot.unwrap())].rating.unwrap();
    let (won, lost) = (change(info.you), change(info.you.map(|slot| 1 - slot)));
    assert!(
        won.before == 1500 && won.after > 1600 && lost.after < 1400,
        "{won:?} {lost:?}"
    );
    assert_eq!((result.players[0].place, result.players[1].place).min((1, 2)), (1, 2));
}

#[tokio::test]
async fn friends_see_each_other_and_can_invite() {
    let server = Server::start().await;
    let (a, b) = (server.account("Farid").await, server.account("Layla").await);
    let (mut one, mut two) = (server.connect(&a).await, server.connect(&b).await);
    let add = async |token: &str, name: &str| {
        let request = server
            .http
            .post(server.at("/api/me/friends"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "name": name }));
        assert!(request.send().await.unwrap().status().is_success());
    };
    one.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 2,
    })
    .await
    .unwrap();
    add(&a.token, "layla").await;
    two.expect(|m| (*m == ServerMessage::FriendsChanged).then_some(()))
        .await
        .unwrap();
    one.send(&ClientMessage::Invite { user: b.profile.id }).await.unwrap();
    assert_eq!(error(&mut one).await, ErrorCode::NotFound, "not friends yet");
    add(&b.token, "Farid").await;
    let friends: Vec<Friend> = loadtest::get(&server.http, &server.at("/api/me/friends"), &b.token)
        .await
        .unwrap();
    assert_eq!(serde_json::to_value(friends[0].presence).unwrap(), "in_room");

    one.send(&ClientMessage::Invite { user: b.profile.id }).await.unwrap();
    let code = two
        .expect(|m| {
            if let ServerMessage::Invitation { code, .. } = m {
                Some(code.clone())
            } else {
                None
            }
        })
        .await
        .unwrap();
    two.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
    let presence =
        |m: &ServerMessage| matches!(m, ServerMessage::Presence { user, .. } if *user == b.profile.id).then(|| format!("{m:?}"));
    assert!(one.expect(presence).await.unwrap().contains("InRoom"));
    drop(two);
    assert!(one.expect(presence).await.unwrap().contains("Offline"));
}

#[tokio::test]
async fn a_second_connection_replaces_the_first_and_keeps_the_room() {
    let server = Server::start().await;
    let session = server.guest().await;
    let mut first = server.connect(&session).await;
    first
        .send(&ClientMessage::CreateRoom {
            settings: settings(),
            players: 2,
        })
        .await
        .unwrap();
    let code = room(&mut first, |_| true).await.code;
    let (_second, restored, _) = server.connect_full(&session).await;
    assert_eq!(restored.unwrap().code, code);
    assert_eq!(error(&mut first).await, ErrorCode::Replaced);
    while first.receive().await.unwrap() {}
}

#[tokio::test]
async fn rooms_survive_a_restart() {
    let mut server = Server::start().await;
    let session = server.guest().await;
    let mut host = server.connect(&session).await;
    host.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 2,
    })
    .await
    .unwrap();
    let code = room(&mut host, |_| true).await.code;
    tokio::time::sleep(Duration::from_millis(200)).await;
    server.stop().await;
    server.launch(std::sync::Arc::new(simulation_host::fake::FakeEngine)).await;
    let (_, restored, _) = server.connect_full(&session).await;
    assert_eq!(restored.unwrap().code, code);
}

#[tokio::test]
async fn versions_must_match() {
    let server = Server::start().await;
    let session = server.guest().await;
    for (protocol, abi) in [(99, protocol::generated::ABI_VERSION), (protocol::PROTOCOL_VERSION, 1)] {
        let mut client = loadtest::Client::open(&server.url).await.unwrap();
        client.hello(protocol, abi, &session.token).await.unwrap();
        assert_eq!(error(&mut client).await, ErrorCode::VersionMismatch);
        // The first ping may still be on its way. Then the server hangs up.
        while client.receive().await.unwrap() {}
    }
    // A browser may answer the server's ping before the page has said hello.
    let mut client = loadtest::Client::open(&server.url).await.unwrap();
    client.send_raw(Message::Pong(Default::default())).await.unwrap();
    client
        .hello(protocol::PROTOCOL_VERSION, protocol::generated::ABI_VERSION, &session.token)
        .await
        .unwrap();
    client
        .expect(|message| matches!(message, ServerMessage::Welcome { .. }).then_some(()))
        .await
        .unwrap();
    let mut client = loadtest::Client::connect(&server.url, "not a token").await.unwrap();
    assert_eq!(error(&mut client).await, ErrorCode::SessionExpired);
    let mut client = loadtest::Client::open(&server.url).await.unwrap();
    client.send(&ClientMessage::JoinMatch { id: Uuid::nil() }).await.unwrap();
    assert_eq!(error(&mut client).await, ErrorCode::InvalidRequest, "no hello");
}
