use crate::common::{Server, error, room, settings};
use protocol::api::{ApiError, Report};
use protocol::messages::{Channel, ClientMessage, ErrorCode, ServerMessage};
use reqwest::StatusCode;
use serde_json::json;

#[tokio::test]
async fn a_report_carries_evidence_and_a_ban_takes_effect_at_once() {
    let server = Server::start().await;
    let (moderator, victim, rude) = (
        server.account("Qadi").await,
        server.account("Salim").await,
        server.account("Rude One").await,
    );
    sqlx::query("UPDATE users SET moderator = true WHERE name = 'Qadi'")
        .execute(&server.db)
        .await
        .unwrap();
    let (mut a, mut b) = (server.connect(&victim).await, server.connect(&rude).await);
    a.send(&ClientMessage::CreateRoom {
        settings: settings(),
        players: 2,
    })
    .await
    .unwrap();
    let code = room(&mut a, |_| true).await.code;
    b.send(&ClientMessage::JoinRoom { code, spectate: false }).await.unwrap();
    let say = |text: &str| ClientMessage::Chat {
        channel: Channel::Room,
        text: text.into(),
    };
    b.send(&say("something nasty")).await.unwrap();
    a.expect(|m| matches!(m, ServerMessage::Chat { .. }).then_some(()))
        .await
        .unwrap();

    let post = async |token: &str, path: &str, body| {
        server
            .http
            .post(server.at(path))
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .unwrap()
    };
    let report = json!({ "user": rude.profile.id, "reason": "abuse", "details": "insults" });
    assert_eq!(
        post(&victim.token, "/api/reports", report).await.status(),
        StatusCode::CREATED
    );
    let open = server
        .http
        .get(server.at("/api/moderation/reports"))
        .bearer_auth(&victim.token)
        .send()
        .await
        .unwrap();
    assert_eq!(open.status(), StatusCode::FORBIDDEN);
    let reports: Vec<Report> = loadtest::get(&server.http, &server.at("/api/moderation/reports"), &moderator.token)
        .await
        .unwrap();
    assert_eq!(
        (reports[0].name.as_str(), reports[0].chat.as_slice()),
        ("Rude One", &["something nasty".to_owned()][..])
    );

    let sanction =
        |kind: &str| json!({ "user": rude.profile.id, "kind": kind, "hours": 24, "reason": "insults", "report": reports[0].id });
    assert_eq!(
        post(&victim.token, "/api/moderation/sanctions", sanction("ban"))
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        post(&moderator.token, "/api/moderation/sanctions", sanction("mute"))
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    b.send(&say("more")).await.unwrap();
    assert_eq!(error(&mut b).await, ErrorCode::Muted);
    assert_eq!(
        post(&moderator.token, "/api/moderation/sanctions", sanction("ban"))
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(error(&mut b).await, ErrorCode::Banned);
    let me = server
        .http
        .get(server.at("/api/me"))
        .bearer_auth(&rude.token)
        .send()
        .await
        .unwrap();
    assert_eq!(me.json::<ApiError>().await.unwrap().code, ErrorCode::Banned);

    let log: Vec<(String, String)> = sqlx::query_as("SELECT action, reason FROM moderation_actions ORDER BY id")
        .fetch_all(&server.db)
        .await
        .unwrap();
    assert_eq!(
        log.iter().map(|(action, _)| action.as_str()).collect::<Vec<_>>(),
        ["mute", "ban"]
    );
    let left: Vec<Report> = loadtest::get(&server.http, &server.at("/api/moderation/reports"), &moderator.token)
        .await
        .unwrap();
    assert!(left.is_empty());
}
