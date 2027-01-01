//! What a match leaves behind: a command log while it runs, and results, ratings and a replay when it ends.
//!
//! The match thread only hands over records. One task per match writes them, in order, and keeps trying while the
//! database is away, so a slow disk never slows a tick.
use crate::{App, rating::Rating};
use anyhow::{Context, Result};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use protocol::{
    generated::ABI_VERSION,
    messages::{EndReason, MatchInfo, MatchResult, Mode, Outcome, PlayerResult, RatingChange},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, PgTransaction};
use std::{
    collections::HashMap,
    io::{Read, Write},
    time::Duration,
};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender};
use uuid::Uuid;

/// Everything that defines a match before its first tick.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Setup {
    pub info: MatchInfo,
    /// Words for `sod_world_new`.
    pub config: Vec<i32>,
    /// Anyone may watch. Otherwise only `guests`.
    pub public: bool,
    pub guests: Vec<Uuid>,
    /// The room it came from.
    pub room: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LogEntry {
    /// Ticks completed when the command was applied.
    pub tick: u32,
    pub player: u8,
    pub words: Vec<i32>,
}

pub struct Standing {
    pub slot: u8,
    pub score: i32,
    pub kills: i32,
    pub losses: i32,
    pub buildings_lost: i32,
}

pub struct Ending {
    pub reason: EndReason,
    pub winner_team: Option<u8>,
    pub ticks: u32,
    pub standings: Vec<Standing>,
}

impl Ending {
    pub fn failed(ticks: u32, setup: &Setup) -> Self {
        let standing = |slot| Standing {
            slot,
            score: 0,
            kills: 0,
            losses: 0,
            buildings_lost: 0,
        };
        Self {
            reason: EndReason::Failed,
            winner_team: None,
            ticks,
            standings: setup.info.players.iter().map(|player| standing(player.slot)).collect(),
        }
    }

    fn outcome(&self, team: u8) -> Outcome {
        match (self.reason, self.winner_team) {
            (_, Some(winner)) if winner == team => Outcome::Victory,
            (_, Some(_)) | (EndReason::Abandoned, None) => Outcome::Defeat,
            (_, None) => Outcome::Draw,
        }
    }
}

pub enum Record {
    Log {
        last_tick: u32,
        entries: Vec<LogEntry>,
    },
    Checkpoint {
        tick: u32,
        applied: usize,
        save: Vec<u8>,
    },
    End {
        ending: Ending,
        log: Vec<LogEntry>,
        checksums: Vec<(u32, String)>,
    },
}

/// The match thread's side.
pub struct Recorder {
    records: UnboundedSender<Record>,
    log: Vec<LogEntry>,
    flushed: usize,
    checksums: Vec<(u32, String)>,
}

impl Recorder {
    pub fn new(records: UnboundedSender<Record>) -> Self {
        Self {
            records,
            log: Vec::new(),
            flushed: 0,
            checksums: Vec::new(),
        }
    }

    pub fn resume(&mut self, resume: Resume) {
        self.flushed = resume.log.len();
        self.log = resume.log;
    }

    pub fn command(&mut self, tick: u32, player: u8, words: Vec<i32>) {
        self.log.push(LogEntry { tick, player, words });
    }

    pub fn checksum(&mut self, tick: u32, sum: u64) {
        self.checksums.push((tick, format!("{sum:x}")));
    }

    fn send(&self, record: Record) {
        // Fails only when the writer is gone, which happens when the whole server stops.
        let _ = self.records.send(record);
    }

    pub fn flush(&mut self, last_tick: u32) {
        let entries = self.log[self.flushed..].to_vec();
        self.flushed = self.log.len();
        self.send(Record::Log { last_tick, entries });
    }

    pub fn checkpoint(&self, tick: u32, save: Vec<u8>) {
        self.send(Record::Checkpoint {
            tick,
            applied: self.log.len(),
            save,
        });
    }

    pub fn finish(self, ending: Ending) {
        let _ = self.records.send(Record::End {
            ending,
            log: self.log,
            checksums: self.checksums,
        });
    }
}

/// Where to continue an interrupted match.
pub struct Resume {
    /// Empty when the match never reached its first checkpoint.
    pub save: Option<Vec<u8>>,
    pub from_tick: u32,
    /// Log entries the save already contains.
    pub applied: usize,
    pub to_tick: u32,
    pub log: Vec<LogEntry>,
}

pub async fn create(app: &App, setup: &Setup) -> Result<()> {
    let info = &setup.info;
    let mut tx = app.db.begin().await?;
    sqlx::query(
        "INSERT INTO matches (id, server, mode, ranked, config, engine, setup, map) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(info.id)
    .bind(&app.config.server_name)
    .bind(info.mode.name())
    .bind(info.ranked)
    .bind(&setup.config)
    .bind(app.engine.version())
    .bind(sqlx::types::Json(setup))
    .bind(i16::from(info.map))
    .execute(&mut *tx)
    .await?;
    for player in &info.players {
        sqlx::query("INSERT INTO match_players (match_id, slot, user_id, computer, team, color) VALUES ($1, $2, $3, $4, $5, $6)")
            .bind(info.id)
            .bind(i16::from(player.slot))
            .bind(player.user)
            .bind(player.user.is_none())
            .bind(i16::from(player.team))
            .bind(i16::from(player.color))
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn load(app: &App, id: Uuid) -> Result<Resume> {
    let checkpoint: Option<(i32, i32, String)> =
        sqlx::query_as("SELECT tick, applied, object_key FROM match_checkpoints WHERE match_id = $1")
            .bind(id)
            .fetch_optional(&app.db)
            .await?;
    let parts: Vec<(i32, Vec<u8>)> = sqlx::query_as("SELECT last_tick, entries FROM match_log WHERE match_id = $1 ORDER BY part")
        .bind(id)
        .fetch_all(&app.db)
        .await?;
    let mut log = Vec::new();
    for (_, entries) in &parts {
        log.extend(serde_json::from_slice::<Vec<LogEntry>>(entries)?);
    }
    let (from_tick, applied, save) = match checkpoint {
        Some((tick, applied, key)) => {
            let mut save = Vec::new();
            GzDecoder::new(app.storage.get(&key).await?.as_slice()).read_to_end(&mut save)?;
            (tick as u32, applied as usize, Some(save))
        }
        None => (0, 0, None),
    };
    let to_tick = parts.last().map_or(from_tick, |(tick, _)| from_tick.max(*tick as u32));
    Ok(Resume {
        save,
        from_tick,
        applied,
        to_tick,
        log,
    })
}

fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder
        .write_all(bytes)
        .and_then(|()| encoder.finish())
        .expect("writing to memory cannot fail")
}

/// Tries until it works. Every write here is safe to repeat.
async fn insist<T, F: Future<Output = Result<T>>>(what: &str, work: impl Fn() -> F) -> T {
    let mut wait = Duration::from_millis(500);
    loop {
        match work().await {
            Ok(value) => return value,
            Err(error) => {
                metrics::counter!("sod_record_failures_total").increment(1);
                tracing::error!(error = format!("{error:#}"), what, "could not store match data, trying again");
                tokio::time::sleep(wait).await;
                wait = (wait * 2).min(Duration::from_secs(30));
            }
        }
    }
}

/// Writes records until the match ends. `None` when it was suspended.
pub async fn write(
    app: &App,
    setup: &Setup,
    first_part: i32,
    mut records: UnboundedReceiver<Record>,
) -> Option<(MatchResult, Vec<(Uuid, String)>)> {
    let id = setup.info.id;
    let mut part = first_part;
    while let Some(record) = records.recv().await {
        match record {
            Record::Log { last_tick, entries } => {
                let entries = serde_json::to_vec(&entries).expect("log entries are plain data");
                insist("command log", || async {
                    sqlx::query("INSERT INTO match_log VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING")
                        .bind(id)
                        .bind(part)
                        .bind(last_tick as i32)
                        .bind(&entries)
                        .execute(&app.db)
                        .await?;
                    Ok(())
                })
                .await;
                part += 1;
            }
            Record::Checkpoint { tick, applied, save } => {
                let key = format!("checkpoints/{id}/{tick}");
                let packed = tokio::task::spawn_blocking(move || gzip(&save))
                    .await
                    .expect("compression does not panic");
                insist("checkpoint", || async {
                    app.storage.put(&key, packed.clone()).await?;
                    let old: Option<String> = sqlx::query_scalar(
                        "WITH old AS (SELECT object_key FROM match_checkpoints WHERE match_id = $1),
                         new AS (INSERT INTO match_checkpoints VALUES ($1, $2, $3, $4)
                            ON CONFLICT (match_id) DO UPDATE SET tick = $2, applied = $3, object_key = $4)
                         SELECT object_key FROM old",
                    )
                    .bind(id)
                    .bind(tick as i32)
                    .bind(applied as i32)
                    .bind(&key)
                    .fetch_optional(&app.db)
                    .await?;
                    if let Some(old) = old.filter(|old| *old != key) {
                        app.storage.delete(&old).await;
                    }
                    Ok(())
                })
                .await;
            }
            Record::End { ending, log, checksums } => {
                let replay = replay_file(app, setup, &ending, &log, &checksums);
                return Some(insist("result", || finish(app, setup, &ending, &replay)).await);
            }
        }
    }
    None
}

/// Players appear by number only, so a replay holds no names.
fn replay_file(app: &App, setup: &Setup, ending: &Ending, log: &[LogEntry], checksums: &[(u32, String)]) -> Vec<u8> {
    let players = setup
        .info
        .players
        .iter()
        .map(|p| json!({ "slot": p.slot, "team": p.team, "color": p.color }));
    let commands = log.iter().map(|entry| json!([entry.tick, entry.player, entry.words]));
    let replay = json!({
        "format": 1,
        "abi": ABI_VERSION,
        "engine": app.engine.version(),
        "mode": setup.info.mode,
        "config": setup.config,
        "players": players.collect::<Vec<_>>(),
        "ticks": ending.ticks,
        "commands": commands.collect::<Vec<_>>(),
        "checksums": checksums,
        "winner_team": ending.winner_team,
        "reason": ending.reason,
    });
    gzip(replay.to_string().as_bytes())
}

/// Stores the result once. Returns it with the achievements it earned.
async fn finish(app: &App, setup: &Setup, ending: &Ending, replay: &[u8]) -> Result<(MatchResult, Vec<(Uuid, String)>)> {
    let info = &setup.info;
    let failed = ending.reason == EndReason::Failed;
    let key = format!("replays/{}", info.id);
    // A failed match keeps its replay too: it is the best way to find out why.
    app.storage.put(&key, replay.to_vec()).await?;
    let mut tx = app.db.begin().await?;
    let ratings = if info.ranked && !failed {
        rate(&mut tx, setup, ending).await?
    } else {
        HashMap::new()
    };
    let mut earned = Vec::new();
    let mut players = Vec::new();
    for standing in &ending.standings {
        let player = info
            .players
            .iter()
            .find(|p| p.slot == standing.slot)
            .context("a standing for an unknown player")?;
        let outcome = ending.outcome(player.team);
        let rating = ratings.get(&standing.slot).copied();
        sqlx::query(
            "UPDATE match_players SET outcome = $3, score = $4, kills = $5, losses = $6, buildings_lost = $7,
                rating_before = $8, rating_after = $9 WHERE match_id = $1 AND slot = $2",
        )
        .bind(info.id)
        .bind(i16::from(standing.slot))
        .bind(outcome_name(outcome))
        .bind(standing.score)
        .bind(standing.kills)
        .bind(standing.losses)
        .bind(standing.buildings_lost)
        .bind(rating.map(|r| r.before))
        .bind(rating.map(|r| r.after))
        .execute(&mut *tx)
        .await?;
        if let Some(user) = player.user.filter(|_| !failed) {
            count(&mut tx, user, outcome, standing, ending.ticks).await?;
            for achievement in achievements(&mut tx, user, setup, outcome, &ratings, ending).await? {
                earned.push((user, achievement));
            }
        }
        players.push(PlayerResult {
            slot: standing.slot,
            outcome,
            score: standing.score,
            kills: standing.kills,
            losses: standing.losses,
            buildings_lost: standing.buildings_lost,
            rating,
        });
    }
    let reason = serde_json::to_value(ending.reason)?;
    sqlx::query("UPDATE matches SET status = $2, ended_at = now(), ticks = $3, reason = $4, winner_team = $5 WHERE id = $1")
        .bind(info.id)
        .bind(if failed { "failed" } else { "finished" })
        .bind(ending.ticks as i32)
        .bind(reason.as_str())
        .bind(ending.winner_team.map(i16::from))
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO replay_metadata (match_id, object_key, bytes, sha256, engine) VALUES ($1, $2, $3, $4, $5)")
        .bind(info.id)
        .bind(&key)
        .bind(replay.len() as i32)
        .bind(crate::limits::hex(&Sha256::digest(replay)))
        .bind(app.engine.version())
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM match_log WHERE match_id = $1")
        .bind(info.id)
        .execute(&mut *tx)
        .await?;
    let checkpoint: Option<String> = sqlx::query_scalar("DELETE FROM match_checkpoints WHERE match_id = $1 RETURNING object_key")
        .bind(info.id)
        .fetch_optional(&mut *tx)
        .await?;
    tx.commit().await?;
    if let Some(key) = checkpoint {
        app.storage.delete(&key).await;
    }
    let result = MatchResult {
        reason: ending.reason,
        winner_team: ending.winner_team,
        ticks: ending.ticks,
        players,
    };
    Ok((result, earned))
}

fn outcome_name(outcome: Outcome) -> &'static str {
    match outcome {
        Outcome::Victory => "victory",
        Outcome::Defeat => "defeat",
        Outcome::Draw => "draw",
    }
}

async fn count(tx: &mut PgTransaction<'_>, user: Uuid, outcome: Outcome, standing: &Standing, ticks: u32) -> Result<()> {
    sqlx::query(
        "UPDATE player_statistics SET matches = matches + 1, victories = victories + ($2 = 'victory')::int,
            defeats = defeats + ($2 = 'defeat')::int, draws = draws + ($2 = 'draw')::int, kills = kills + $3,
            losses = losses + $4, buildings_lost = buildings_lost + $5, seconds_played = seconds_played + $6
         WHERE user_id = $1",
    )
    .bind(user)
    .bind(outcome_name(outcome))
    .bind(standing.kills)
    .bind(standing.losses)
    .bind(standing.buildings_lost)
    .bind((ticks / protocol::generated::TICKS_PER_SECOND) as i32)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn achievements(
    tx: &mut PgTransaction<'_>,
    user: Uuid,
    setup: &Setup,
    outcome: Outcome,
    ratings: &HashMap<u8, RatingChange>,
    ending: &Ending,
) -> Result<Vec<String>> {
    let mut earned = Vec::new();
    let humans = setup.info.players.iter().filter(|p| p.user.is_some());
    let me = humans
        .clone()
        .find(|p| p.user == Some(user))
        .context("a result for someone who did not play")?;
    let own = me.team;
    let rating = ratings.get(&me.slot);
    // Practice against the computer does not count.
    let contested = humans.clone().any(|p| p.team != own);
    if outcome == Outcome::Victory && contested && ending.reason == EndReason::Conquest {
        let victories: i32 = sqlx::query_scalar("SELECT victories FROM player_statistics WHERE user_id = $1")
            .bind(user)
            .fetch_one(&mut **tx)
            .await?;
        earned.push("online_first_victory");
        earned.extend((victories >= 10).then_some("online_ten_victories"));
        earned.extend((victories >= 100).then_some("online_hundred_victories"));
        earned.extend((humans.clone().filter(|p| p.team == own).count() > 1).then_some("online_team_victory"));
        let mut giants = humans.filter(|p| p.team != own).filter_map(|p| ratings.get(&p.slot));
        let giant = rating.is_some_and(|mine| giants.any(|other| other.before >= mine.before + 200));
        earned.extend(giant.then_some("online_giant_slayer"));
    }
    earned.extend(rating.map(|_| "online_ranked_debut"));
    let new = sqlx::query_scalar(
        "INSERT INTO player_achievements (user_id, achievement_id) SELECT $1, unnest($2::text[])
         ON CONFLICT DO NOTHING RETURNING achievement_id",
    )
    .bind(user)
    .bind(&earned)
    .fetch_all(&mut **tx)
    .await?;
    Ok(new)
}

pub async fn current_rating<'e>(db: impl sqlx::PgExecutor<'e>, user: Uuid, mode: Mode) -> Result<Rating> {
    let latest: Option<(f64, f64, f64, bool)> = sqlx::query_as(
        "SELECT rating, deviation, volatility, season_id = (SELECT max(id) FROM seasons) FROM rankings
         WHERE user_id = $1 AND mode = $2 ORDER BY season_id DESC LIMIT 1",
    )
    .bind(user)
    .bind(mode.name())
    .fetch_optional(db)
    .await?;
    Ok(
        latest.map_or_else(Rating::default, |(rating, deviation, volatility, current)| {
            let rating = Rating {
                rating,
                deviation,
                volatility,
            };
            if current { rating } else { rating.next_season() }
        }),
    )
}

/// Every player meets each opposing team as if it were one opponent.
async fn rate(tx: &mut PgTransaction<'_>, setup: &Setup, ending: &Ending) -> Result<HashMap<u8, RatingChange>> {
    let mode = setup.info.mode;
    // One ranked match at a time writes ratings, so two that end together cannot overwrite each other.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('ratings'))")
        .execute(&mut **tx)
        .await?;
    let mut teams: HashMap<u8, Vec<Rating>> = HashMap::new();
    let mut before = Vec::new();
    for player in &setup.info.players {
        if let Some(user) = player.user {
            // An account deleted during the match leaves nothing to rate.
            let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT FROM users WHERE id = $1)")
                .bind(user)
                .fetch_one(&mut **tx)
                .await?;
            let rating = current_rating(&mut **tx, user, mode).await?;
            teams.entry(player.team).or_default().push(rating);
            if exists {
                before.push((player, user, rating));
            }
        }
    }
    let mut changes = HashMap::new();
    for (player, user, old) in before {
        let own = ending.outcome(player.team);
        let results: Vec<(Rating, f64)> = teams
            .iter()
            .filter(|(team, _)| **team != player.team)
            .map(|(team, members)| {
                let score = match (own, ending.outcome(*team)) {
                    (Outcome::Victory, _) => 1.0,
                    (_, Outcome::Victory) => 0.0,
                    _ => 0.5,
                };
                (Rating::team(members), score)
            })
            .collect();
        let new = old.update(&results);
        sqlx::query(
            "INSERT INTO rankings (season_id, mode, user_id, rating, deviation, volatility, games, victories)
             VALUES ((SELECT max(id) FROM seasons), $1, $2, $3, $4, $5, 1, $6)
             ON CONFLICT (season_id, mode, user_id) DO UPDATE SET rating = $3, deviation = $4, volatility = $5,
                games = rankings.games + 1, victories = rankings.victories + $6",
        )
        .bind(mode.name())
        .bind(user)
        .bind(new.rating)
        .bind(new.deviation)
        .bind(new.volatility)
        .bind(i32::from(own == Outcome::Victory))
        .execute(&mut **tx)
        .await?;
        let change = RatingChange {
            before: old.rating.round() as i32,
            after: new.rating.round() as i32,
        };
        changes.insert(player.slot, change);
    }
    Ok(changes)
}

/// Gives up on a match that cannot resume, for example because the rules changed with an update.
pub async fn abandon(db: &PgPool, id: Uuid) -> Result<()> {
    sqlx::query("UPDATE matches SET status = 'failed', reason = 'failed', ended_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}
