//! Fills a server with matches of scripted players and reports what they experienced.
//!
//!   cargo run --release -p loadtest -- --server http://localhost:8080 --matches 4 --players 8 --seconds 60
//!
//! The server needs a high LIMIT_SCALE, because every player comes from the same address.
use anyhow::{Context, Result, bail};
use loadtest::{Client, guest};
use protocol::{
    generated::command,
    messages::{ClientMessage, Occupant, RoomSettings, ServerMessage, Style},
};
use std::time::{Duration, Instant};
use tokio::task::JoinSet;

#[derive(Clone)]
struct Options {
    server: String,
    matches: usize,
    players: u8,
    seconds: u64,
    size: u16,
    /// Starting goods in percent. The stand-in world turns 100 into 60 units for each player.
    scale: u16,
    /// Seats for computer lords besides the players, so that settlements grow and go to war as in a real match.
    lords: u8,
}

fn options() -> Result<Options> {
    let mut options = Options {
        server: "http://127.0.0.1:8080".into(),
        matches: 1,
        players: 8,
        seconds: 30,
        size: 256,
        scale: 100,
        lords: 0,
    };
    let mut arguments = std::env::args().skip(1);
    while let Some(name) = arguments.next() {
        let value = arguments.next().with_context(|| format!("{name} needs a value"))?;
        match name.as_str() {
            "--server" => options.server = value,
            "--matches" => options.matches = value.parse()?,
            "--players" => options.players = value.parse()?,
            "--seconds" => options.seconds = value.parse()?,
            "--size" => options.size = value.parse()?,
            "--scale" => options.scale = value.parse()?,
            "--lords" => options.lords = value.parse()?,
            _ => bail!("unknown option {name}"),
        }
    }
    Ok(options)
}

/// What one player saw.
struct Seen {
    client: Client,
    /// Milliseconds from a command to its verdict.
    verdicts: Vec<f64>,
    seconds: f64,
}

#[tokio::main]
async fn main() -> Result<()> {
    let options = options()?;
    let mut matches = JoinSet::new();
    for _ in 0..options.matches {
        matches.spawn(play(options.clone()));
    }
    let mut seen = Vec::new();
    while let Some(result) = matches.join_next().await {
        seen.extend(result??);
    }
    report(&options, &seen);
    Ok(())
}

async fn play(options: Options) -> Result<Vec<Seen>> {
    let http = reqwest::Client::builder().no_proxy().build()?;
    let mut clients = Vec::new();
    for _ in 0..options.players {
        let session = guest(&http, &options.server).await?;
        clients.push(Client::connect(&options.server, &session.token).await?);
    }
    let settings = RoomSettings {
        name: "Load test".into(),
        style: Style::FreeForAll,
        public: false,
        map: 0,
        size: options.size,
        seed: None,
        start_scale: options.scale,
        no_fog: false,
        reckoning: false,
        land: false,
        riches: false,
        mechanics: 0,
        spectators: false,
    };
    let players = options.players;
    let seats = players + options.lords;
    clients[0]
        .send(&ClientMessage::CreateRoom {
            settings,
            players: seats,
        })
        .await?;
    let room = |m: &ServerMessage| {
        if let ServerMessage::Room { room } = m {
            Some(room.clone())
        } else {
            None
        }
    };
    let code = clients[0].expect(room).await?.code;
    // A change to the room takes back every "ready", so the lords sit down first.
    for slot in players..seats {
        let occupant = Occupant::Computer {
            personality: slot % 6,
            difficulty: 3,
        };
        clients[0].send(&ClientMessage::SetSlot { slot, occupant }).await?;
    }
    let seated = |m: &ServerMessage| {
        let count = room(m).map_or(0, |room| format!("{room:?}").matches("Computer {").count());
        (count == usize::from(options.lords)).then_some(())
    };
    if options.lords > 0 {
        clients[0].expect(seated).await?;
    }
    for client in &mut clients[1..] {
        let code = code.clone();
        client.send(&ClientMessage::JoinRoom { code, spectate: false }).await?;
        client.send(&ClientMessage::Ready { ready: true }).await?;
    }
    let all_ready = |m: &ServerMessage| {
        let count = room(m).map_or(0, |room| format!("{room:?}").matches("ready: true").count());
        (count == usize::from(players) - 1).then_some(())
    };
    clients[0].expect(all_ready).await?;
    clients[0].send(&ClientMessage::Start).await?;
    let mut playing = JoinSet::new();
    for client in clients {
        playing.spawn(fight(client, options.clone()));
    }
    let mut seen = Vec::new();
    while let Some(result) = playing.join_next().await {
        seen.push(result??);
    }
    Ok(seen)
}

/// Sends the whole army somewhere else every three seconds.
async fn fight(mut client: Client, options: Options) -> Result<Seen> {
    let found = |m: &ServerMessage| {
        if let ServerMessage::MatchFound { info } = m {
            Some(info.clone())
        } else {
            None
        }
    };
    let info = client.expect(found).await?;
    let slot = info.you.context("not a player of this match")?;
    client.send(&ClientMessage::JoinMatch { id: info.id }).await?;
    client.wait(|client| (client.tick() > 0).then_some(())).await?;
    client.traffic.view_bytes.clear();
    client.traffic.arrivals.clear();
    client.traffic.raw_words = 0;
    let started = Instant::now();
    let mut verdicts = Vec::new();
    while started.elapsed() < Duration::from_secs(options.seconds) {
        let army: Vec<i32> = client
            .units()
            .into_iter()
            .filter(|(_, owner)| *owner == slot)
            .map(|(id, _)| id)
            .collect();
        let limit = i32::from(options.size) * 1024 * 9 / 10;
        let (x, y) = (rand::random_range(0..limit), rand::random_range(0..limit));
        let words = [&[command::MOVE, x, y, 0, 0, army.len() as i32], army.as_slice()].concat();
        let asked = Instant::now();
        client.order(words).await?;
        verdicts.push(asked.elapsed().as_secs_f64() * 1000.0);
        client.listen(Duration::from_secs(3)).await?;
    }
    let seconds = started.elapsed().as_secs_f64();
    Ok(Seen {
        client,
        verdicts,
        seconds,
    })
}

fn percentile(values: &mut [f64], share: f64) -> f64 {
    values.sort_by(f64::total_cmp);
    values
        .get(((values.len() as f64 - 1.0) * share).round() as usize)
        .copied()
        .unwrap_or(f64::NAN)
}

fn report(options: &Options, seen: &[Seen]) {
    let line = |name: &str, unit: &str, mut values: Vec<f64>| {
        let [middle, high, most] = [0.5, 0.95, 1.0].map(|share| percentile(&mut values, share));
        println!("{name:<34} {middle:>9.1} {high:>9.1} {most:>9.1}  {unit}");
    };
    println!(
        "{} matches of {} players and {} lords on {} x {} tiles",
        options.matches, options.players, options.lords, options.size, options.size
    );
    println!("{:<34} {:>9} {:>9} {:>9}", "", "median", "95 %", "max");
    let total = |one: &Seen| {
        one.client
            .traffic
            .view_bytes
            .iter()
            .map(|bytes| f64::from(*bytes))
            .sum::<f64>()
    };
    line(
        "Views, each player",
        "KB/s",
        seen.iter().map(|one| total(one) / one.seconds / 1000.0).collect(),
    );
    line(
        "One view",
        "bytes",
        seen.iter()
            .flat_map(|one| one.client.traffic.view_bytes.iter().map(|b| f64::from(*b)))
            .collect(),
    );
    line(
        "First view",
        "KB",
        seen.iter()
            .map(|one| f64::from(one.client.traffic.first_view_bytes) / 1000.0)
            .collect(),
    );
    line(
        "Uncompressed, each player",
        "KB/s",
        seen.iter()
            .map(|one| one.client.traffic.raw_words as f64 * 4.0 / one.seconds / 1000.0)
            .collect(),
    );
    line(
        "Views",
        "per second",
        seen.iter()
            .map(|one| one.client.traffic.view_bytes.len() as f64 / one.seconds)
            .collect(),
    );
    let gaps = seen.iter().flat_map(|one| {
        one.client
            .traffic
            .arrivals
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).as_secs_f64() * 1000.0)
    });
    line("Gap between views", "ms", gaps.collect());
    line(
        "Command to verdict",
        "ms",
        seen.iter().flat_map(|one| one.verdicts.iter().copied()).collect(),
    );
    line(
        "Visible units at the end",
        "",
        seen.iter().map(|one| one.client.units().len() as f64).collect(),
    );
}
