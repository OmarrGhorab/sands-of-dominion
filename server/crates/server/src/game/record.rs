//! What a match leaves behind: a command log while it runs, and a result and a replay when it ends.
//!
//! The match thread only hands over records. One task per match writes them, in order, and keeps trying while the
//! database is away, so a slow disk never slows a tick.
use super::settlement::{self, Ending, Settlement};
use crate::{App, castles};
use anyhow::Result;
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use protocol::{
    generated::ABI_VERSION,
    messages::{EndReason, MatchInfo, MatchResult},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use std::{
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
    /// Commands that lay out the world before the first tick, as if player 0 had given them.
    #[serde(default)]
    pub opening: Vec<Vec<i32>>,
    /// What marches against the castle in `info`.
    #[serde(default)]
    pub attack: Option<Attack>,
    /// Anyone may watch. Otherwise only `guests`.
    pub public: bool,
    pub guests: Vec<Uuid>,
    /// The room it came from.
    pub room: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Attack {
    pub side: u8,
    /// Kind and number.
    pub troops: Vec<(u8, u16)>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LogEntry {
    /// Ticks completed when the command was applied.
    pub tick: u32,
    pub player: u8,
    pub words: Vec<i32>,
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
    /// Some have lost while the match goes on.
    Fallen(Ending),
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

    pub fn fallen(&self, ending: Ending) {
        self.send(Record::Fallen(ending));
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
        let rating = match player.user {
            Some(user) if info.ranked => Some(settlement::current_rating(&mut *tx, user, info.mode).await?),
            _ => None,
        };
        // A computer lord has a row as well, without a person.
        let people = player.people().map(Some).chain(player.user.is_none().then_some(None));
        for (chair, user) in (0i16..).zip(people) {
            sqlx::query(
                "INSERT INTO match_players (match_id, slot, chair, user_id, computer, team, color, start_rating, start_deviation)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
            )
            .bind(info.id)
            .bind(i16::from(player.slot))
            .bind(chair)
            .bind(user)
            .bind(user.is_none())
            .bind(i16::from(player.team))
            .bind(i16::from(player.color))
            .bind(rating.map(|rating| rating.rating))
            .bind(rating.map(|rating| rating.deviation))
            .execute(&mut *tx)
            .await?;
        }
    }
    castles::begin(&mut tx, setup).await?;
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
) -> Option<(MatchResult, Vec<Settlement>)> {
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
            Record::Fallen(ending) => {
                let settled = insist("settlement", || async {
                    let mut tx = app.db.begin().await?;
                    let settled = settlement::settle(&mut tx, setup, &ending).await?;
                    tx.commit().await?;
                    Ok(settled)
                });
                let slots: Vec<u8> = ending.standings.iter().map(|standing| standing.slot).collect();
                app.hub.settled(id, &slots, settled.await);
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
    let opening = setup.opening.iter().map(|words| json!([0, 0, words]));
    let commands = opening.chain(log.iter().map(|entry| json!([entry.tick, entry.player, entry.words])));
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

/// Stores the result once. Returns it with what changed for those who played to the end.
async fn finish(app: &App, setup: &Setup, ending: &Ending, replay: &[u8]) -> Result<(MatchResult, Vec<Settlement>)> {
    let id = setup.info.id;
    let key = format!("replays/{id}");
    // A failed match keeps its replay too: it is the best way to find out why.
    app.storage.put(&key, replay.to_vec()).await?;
    let mut tx = app.db.begin().await?;
    let settled = settlement::settle(&mut tx, setup, ending).await?;
    castles::end(&mut tx, setup, ending).await?;
    let players = settlement::results(&mut tx, id).await?;
    let reason = serde_json::to_value(ending.reason)?;
    sqlx::query("UPDATE matches SET status = $2, ended_at = now(), ticks = $3, reason = $4, winner_team = $5 WHERE id = $1")
        .bind(id)
        .bind(if ending.reason == EndReason::Failed {
            "failed"
        } else {
            "finished"
        })
        .bind(ending.ticks as i32)
        .bind(reason.as_str())
        .bind(ending.winner_team.map(i16::from))
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO replay_metadata (match_id, object_key, bytes, sha256, engine) VALUES ($1, $2, $3, $4, $5)")
        .bind(id)
        .bind(&key)
        .bind(replay.len() as i32)
        .bind(crate::limits::hex(&Sha256::digest(replay)))
        .bind(app.engine.version())
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM match_log WHERE match_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let checkpoint: Option<String> = sqlx::query_scalar("DELETE FROM match_checkpoints WHERE match_id = $1 RETURNING object_key")
        .bind(id)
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
    Ok((result, settled))
}

/// Gives up on a match that cannot resume, for example because the rules changed with an update.
pub async fn abandon(db: &PgPool, id: Uuid) -> Result<()> {
    sqlx::query("UPDATE matches SET status = 'failed', reason = 'failed', ended_at = now() WHERE id = $1")
        .bind(id)
        .execute(db)
        .await?;
    Ok(())
}
