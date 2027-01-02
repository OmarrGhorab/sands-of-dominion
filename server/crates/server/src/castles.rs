//! Castles that players build for others to break: publishing, attacking and the score of who stands longest. See
//! docs/decisions/0116-a-score-nobody-can-write.md.
//!
//! The simulation judges every plan and every attack. Nothing a browser sends here is a result.
use crate::{
    App,
    error::{ErrorCode, Failure, Result},
    extract::{Json, MaybeUser, User},
    game::{Attack, Setup, settlement::Ending},
    generated as g,
    hub::room::random_code,
    limits::Limit,
};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
};
use protocol::{
    api::{CastleAttack, CastleOwner, CastlePage, CastlePlan, CastleSummary, PublishCastle, Trial},
    generated::{TICKS_PER_SECOND, command, controller, mode, view_header},
    messages::{Besieged, EndReason, Look, MatchInfo, MatchPlayer, Mode, Office, Person, Style},
};
use serde::Deserialize;
use simulation_host::{Engine, OBSERVER, Simulation, UNDECIDED};
use sqlx::{PgTransaction, Row, postgres::PgRow, types::Json as Stored};
use std::sync::Arc;
use tokio::sync::Semaphore;
use uuid::Uuid;

/// Seats of a challenge, as in engine/src/sim/challenge.blood.
const ARMY: u8 = 0;
const CASTLE: u8 = 1;
/// Bits of the mode word: a world that waits for its plan, and the challenge.
const MODE: i32 = mode::EDIT | mode::CHALLENGE;
const EDIT_BUILDING: i32 = 1;
const EDIT_UNITS: i32 = 2;
const EDIT_PLAY: i32 = 5;
const EDIT_ARMY: i32 = 8;

const MAX_CASTLES: i64 = 10;
/// Guests can send their friends a link too. They come and go, so they get less room.
const MAX_GUEST_CASTLES: i64 = 2;
/// A castle is ranked once this many different players have tried in earnest.
const TESTED: i32 = 3;
const PAGE: i64 = 25;
const BREAKERS: i64 = 10;
const ATTACKS: i64 = 20;
const PUBLISH: Limit = Limit {
    name: "publish_castle",
    count: 12,
    seconds: 3600,
};
/// A trial takes some seconds of a core, and matches come first.
static TRIALS: Semaphore = Semaphore::const_new(1);

// ── Plans ──────────────────────────────────────────────────────────────────────────────────────
/// The config words of a challenge. Nobody rules the castle: its garrison keeps it alone.
fn config(land: u8, attacker: i32) -> Option<Vec<i32>> {
    let (map, seed) = *g::CHALLENGE_LANDS.get(usize::from(land))?;
    let world = [g::CHALLENGE_SIZE, seed, 0, map, 2, 100, 0, MODE];
    let seats = [attacker, 0, 0, 3, controller::COMPUTER, 1, 0, 3];
    Some([world, seats].concat())
}

/// The commands that lay out a castle and the army before it, and begin.
fn opening(plan: &CastlePlan, side: u8, troops: &[(u8, u16)]) -> Vec<Vec<i32>> {
    let corner = g::CHALLENGE_SIZE / 2 - g::CHALLENGE_YARD;
    let tile = |x: u8, y: u8| (i32::from(x) + corner) | (i32::from(y) + corner) << 16;
    let castle = i32::from(CASTLE) << 8;
    let edit = |op: i32, a: i32, b: i32, c: i32| vec![command::EDIT, op, a, b, c, 0];
    let buildings = plan.buildings.iter().map(|&[kind, x, y, rotation]| {
        let what = i32::from(kind) | castle | i32::from(rotation) << 16;
        edit(EDIT_BUILDING, what, tile(x, y), 0)
    });
    // Men stand on walls, so the walls come first.
    let men = plan.men.iter().map(|&[kind, x, y, top, duty]| {
        let how = i32::from(top) | i32::from(duty) << 8;
        edit(EDIT_UNITS, i32::from(kind) | castle | 1 << 16, tile(x, y), how)
    });
    let army = troops
        .iter()
        .map(|&(kind, count)| edit(EDIT_ARMY, i32::from(kind) | i32::from(count) << 16, side.into(), 0));
    buildings.chain(men).chain(army).chain([edit(EDIT_PLAY, 0, 0, 0)]).collect()
}

fn men(troops: &[(u8, u16)]) -> i32 {
    troops.iter().map(|(_, count)| i32::from(*count)).sum()
}

/// `None` when the simulation refuses a part of it.
fn lay(engine: &dyn Engine, config: &[i32], opening: &[Vec<i32>]) -> simulation_host::Result<Option<Box<dyn Simulation>>> {
    let Some(mut world) = engine.create(config)? else {
        return Ok(None);
    };
    for words in opening {
        if world.command(ARMY.into(), words)? != 0 {
            return Ok(None);
        }
    }
    Ok(Some(world))
}

/// Lets every ready army of the lords attack from every side. `None` when the plan breaks a rule.
fn trial(engine: &dyn Engine, plan: &CastlePlan) -> simulation_host::Result<Option<Vec<Trial>>> {
    type Share = simulation_host::Result<Option<Vec<Trial>>>;
    let mut attacks = Vec::new();
    for (army, troops) in g::CHALLENGE_ARMIES {
        attacks.extend((0..4).map(|side| (army, troops, side)));
    }
    // Half of the cores, because matches go on meanwhile.
    let threads = std::thread::available_parallelism().map_or(1, |cores| (cores.get() / 2).clamp(1, 4));
    std::thread::scope(|scope| {
        let mut shares = Vec::new();
        for share in attacks.chunks(attacks.len().div_ceil(threads)) {
            let attacks = share.iter();
            let work = attacks.map(|(army, troops, side)| assault(engine, plan, army, troops, *side));
            shares.push(scope.spawn(move || -> Share { work.collect() }));
        }
        let mut results = Vec::new();
        for share in shares {
            let Some(share) = share.join().expect("the simulation does not panic")? else {
                return Ok(None);
            };
            results.extend(share);
        }
        Ok(Some(results))
    })
}

/// One attack of a computer, without anybody watching.
fn assault(
    engine: &dyn Engine,
    plan: &CastlePlan,
    army: &str,
    troops: &[(u8, u16)],
    side: u8,
) -> simulation_host::Result<Option<Trial>> {
    let Some(config) = config(plan.land, controller::COMPUTER) else {
        return Ok(None);
    };
    let Some(mut world) = lay(engine, &config, &opening(plan, side, troops))? else {
        return Ok(None);
    };
    let (mut ticks, mut winner) = (0, UNDECIDED);
    while winner == UNDECIDED && ticks <= g::CHALLENGE_TICKS {
        for _ in 0..TICKS_PER_SECOND {
            world.step()?;
        }
        ticks += TICKS_PER_SECOND as i32;
        winner = world.view(OBSERVER, false)?[view_header::WINNER_TEAM];
    }
    Ok(Some(Trial {
        army: army.to_owned(),
        side,
        fell: winner == i32::from(ARMY),
        ticks: ticks.min(g::CHALLENGE_TICKS),
    }))
}

// ── Publishing ─────────────────────────────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct LordCastle {
    key: String,
    #[serde(flatten)]
    plan: CastlePlan,
}

/// The lords' castles are part of the game, so the table follows the data files.
pub async fn store_lords(db: &sqlx::PgPool) -> anyhow::Result<()> {
    let castles: Vec<LordCastle> = serde_json::from_str(include_str!("castles.json"))?;
    for LordCastle { key, plan } in castles {
        sqlx::query(
            "INSERT INTO castles (code, name, land, plan, rules, trial_ticks, survived, broken) VALUES ($1, $2, $3, $4, $5, $6, $6, false)
             ON CONFLICT (code) DO UPDATE SET land = $3, plan = $4, rules = $5",
        )
        .bind(key.to_uppercase())
        .bind(&key)
        .bind(i16::from(plan.land))
        .bind(Stored(&plan))
        .bind(g::CHALLENGE_RULES)
        .bind(g::CHALLENGE_TICKS)
        .execute(db)
        .await?;
    }
    Ok(())
}

pub async fn publish(
    State(app): State<Arc<App>>,
    user: User,
    Json(body): Json<PublishCastle>,
) -> Result<(StatusCode, axum::Json<CastlePage>)> {
    let name = body.name.trim().to_owned();
    if !(1..=40).contains(&name.chars().count()) || name.chars().any(char::is_control) {
        return Err(Failure::invalid("the name of a castle has 1 to 40 characters"));
    }
    app.limiter.take(&PUBLISH, user.id).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM castles WHERE user_id = $1")
        .bind(user.id)
        .fetch_one(&app.db)
        .await?;
    if count >= if user.guest { MAX_GUEST_CASTLES } else { MAX_CASTLES } {
        return Err(Failure::new(
            ErrorCode::LimitReached,
            "you have published as many castles as you may",
        ));
    }
    let permit = TRIALS.acquire().await?;
    let (engine, plan) = (app.engine.clone(), body.plan.clone());
    let trial = tokio::task::spawn_blocking(move || {
        // Kept until the work is done, also when nobody waits for the answer any more.
        let _permit = permit;
        trial(engine.as_ref(), &plan)
    });
    let trial = trial
        .await?
        .map_err(|error| anyhow::anyhow!("{error:#}"))?
        .ok_or_else(|| Failure::invalid("this castle breaks a rule for castles"))?;
    let fell = trial.iter().filter(|trial| trial.fell).map(|trial| trial.ticks).min();
    let code = loop {
        let code = random_code();
        let stored = sqlx::query(
            "INSERT INTO castles (code, user_id, name, land, plan, trial, rules, trial_ticks, survived, broken)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9) ON CONFLICT (code) DO NOTHING",
        )
        .bind(&code)
        .bind(user.id)
        .bind(&name)
        .bind(i16::from(body.plan.land))
        .bind(Stored(&body.plan))
        .bind(Stored(&trial))
        .bind(g::CHALLENGE_RULES)
        .bind(fell.unwrap_or(g::CHALLENGE_TICKS))
        .bind(fell.is_some())
        .execute(&app.db)
        .await?;
        if stored.rows_affected() == 1 {
            break code;
        }
    };
    Ok((StatusCode::CREATED, axum::Json(page(&app, Some(&user), &code).await?)))
}

/// Owners take down their own castles, moderators any.
pub async fn withdraw(State(app): State<Arc<App>>, user: User, Path(code): Path<String>) -> Result<StatusCode> {
    let gone = sqlx::query("DELETE FROM castles WHERE code = $1 AND (user_id = $2 OR ($3 AND user_id IS NOT NULL))")
        .bind(code)
        .bind(user.id)
        .bind(user.moderator)
        .execute(&app.db)
        .await?;
    if gone.rows_affected() == 0 {
        Err(Failure::not_found("castle"))
    } else {
        Ok(StatusCode::NO_CONTENT)
    }
}

// ── Looking ────────────────────────────────────────────────────────────────────────────────────
/// Castles of registered players under the current rules take part, in this order.
const RANKED: &str = "SELECT c.code, row_number() OVER (ORDER BY c.survived DESC, c.held DESC, c.created_at, c.code)::int AS rank
    FROM castles c JOIN users u ON u.id = c.user_id WHERE NOT u.guest AND c.rules = $1 AND c.breaks + c.held >= $2";
const COLUMNS: &str =
    "c.code, c.name, c.user_id, u.name::text AS owner, c.land, c.survived, c.broken, c.attempts, c.breaks, c.held, r.rank,
    (extract(epoch FROM c.created_at) * 1000)::bigint AS created";

fn summary(row: &PgRow) -> Result<CastleSummary> {
    let owner = Option::zip(row.try_get::<Option<Uuid>, _>("user_id")?, row.try_get("owner")?);
    Ok(CastleSummary {
        code: row.try_get("code")?,
        name: row.try_get("name")?,
        owner: owner.map(|(id, name)| CastleOwner { id, name }),
        land: row.try_get::<i16, _>("land")? as u8,
        survived: row.try_get("survived")?,
        broken: row.try_get("broken")?,
        attempts: row.try_get("attempts")?,
        breaks: row.try_get("breaks")?,
        held: row.try_get("held")?,
        rank: row.try_get("rank")?,
        created: row.try_get("created")?,
    })
}

#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Show {
    /// Who stands longest.
    #[default]
    Ranked,
    /// Those that wait for more attackers, the newest first.
    New,
    Lords,
}

#[derive(Deserialize)]
pub struct Board {
    #[serde(default)]
    show: Show,
    #[serde(default)]
    page: u32,
}

pub async fn board(State(app): State<Arc<App>>, Query(board): Query<Board>) -> Result<axum::Json<Vec<CastleSummary>>> {
    let (which, order) = match board.show {
        Show::Ranked => ("r.rank IS NOT NULL", "r.rank"),
        Show::New => ("r.rank IS NULL AND NOT u.guest AND c.rules = $1", "c.created_at DESC, c.code"),
        Show::Lords => ("c.user_id IS NULL", "c.created_at, c.code"),
    };
    let sql = format!(
        "WITH r AS ({RANKED}) SELECT {COLUMNS} FROM castles c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN r ON r.code = c.code
         WHERE {which} ORDER BY {order} LIMIT {PAGE} OFFSET $3"
    );
    let rows = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(g::CHALLENGE_RULES)
        .bind(TESTED)
        .bind(i64::from(board.page.min(4000)) * PAGE)
        .fetch_all(&app.db)
        .await?;
    rows.iter().map(summary).collect::<Result<_>>().map(axum::Json)
}

pub async fn mine(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<CastleSummary>>> {
    let sql = format!(
        "WITH r AS ({RANKED}) SELECT {COLUMNS} FROM castles c JOIN users u ON u.id = c.user_id LEFT JOIN r ON r.code = c.code
         WHERE c.user_id = $3 ORDER BY c.created_at DESC"
    );
    let rows = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(g::CHALLENGE_RULES)
        .bind(TESTED)
        .bind(user.id)
        .fetch_all(&app.db)
        .await?;
    rows.iter().map(summary).collect::<Result<_>>().map(axum::Json)
}

/// Works without an account, because whoever opens a link wants to see the castle first.
pub async fn show(
    State(app): State<Arc<App>>,
    MaybeUser(user): MaybeUser,
    Path(code): Path<String>,
) -> Result<axum::Json<CastlePage>> {
    page(&app, user.as_ref(), &code.to_uppercase()).await.map(axum::Json)
}

async fn page(app: &App, user: Option<&User>, code: &str) -> Result<CastlePage> {
    let sql = format!(
        "WITH r AS ({RANKED}) SELECT {COLUMNS}, c.plan, c.trial FROM castles c LEFT JOIN users u ON u.id = c.user_id
         LEFT JOIN r ON r.code = c.code WHERE c.code = $3"
    );
    let row = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(g::CHALLENGE_RULES)
        .bind(TESTED)
        .bind(code)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(|| Failure::not_found("castle"))?;
    let castle = summary(&row)?;
    let Stored(mut plan): Stored<CastlePlan> = row.try_get("plan")?;
    let Stored(trial): Stored<Vec<Trial>> = row.try_get("trial")?;
    let mine = Option::zip(user, castle.owner.as_ref()).is_some_and(|(user, owner)| user.id == owner.id);
    if !mine {
        // The walls can be seen from afar, and who waits behind them can't.
        plan.men.clear();
    }
    let breakers = sqlx::query(
        "SELECT * FROM (SELECT DISTINCT ON (a.user_id) a.*, u.name::text AS player, (extract(epoch FROM m.ended_at) * 1000)::bigint AS at
            FROM castle_attacks a JOIN matches m ON m.id = a.match_id JOIN users u ON u.id = a.user_id
            WHERE a.castle = $1 AND a.fell AND a.counts ORDER BY a.user_id, a.ticks, a.match_id) best
         ORDER BY ticks, match_id LIMIT $2",
    )
    .bind(code)
    .bind(BREAKERS)
    .fetch_all(&app.db)
    .await?;
    let attacks = if mine {
        sqlx::query(
            "SELECT a.*, coalesce(u.name::text, '') AS player, (extract(epoch FROM m.ended_at) * 1000)::bigint AS at
             FROM castle_attacks a JOIN matches m ON m.id = a.match_id LEFT JOIN users u ON u.id = a.user_id
             WHERE a.castle = $1 AND a.fell IS NOT NULL ORDER BY a.match_id DESC LIMIT $2",
        )
        .bind(code)
        .bind(ATTACKS)
        .fetch_all(&app.db)
        .await?
    } else {
        Vec::new()
    };
    Ok(CastlePage {
        castle,
        plan,
        mine,
        trial,
        breakers: breakers.iter().map(attack).collect::<Result<_>>()?,
        attacks: attacks.iter().map(attack).collect::<Result<_>>()?,
    })
}

fn attack(row: &PgRow) -> Result<CastleAttack> {
    Ok(CastleAttack {
        id: row.try_get("match_id")?,
        player: row.try_get("player")?,
        fell: row.try_get("fell")?,
        ticks: row.try_get("ticks")?,
        men: row.try_get("men")?,
        lost: row.try_get("lost")?,
        side: row.try_get::<i16, _>("side")? as u8,
        at: row.try_get("at")?,
    })
}

// ── Attacking ──────────────────────────────────────────────────────────────────────────────────
/// A match of this player against a castle. The simulation judges the army when the match starts.
pub async fn besiege(app: &App, person: Person, code: &str, side: u8, troops: Vec<(u8, u16)>) -> Result<Setup> {
    if troops.len() > 32 {
        return Err(Failure::invalid("too many kinds of soldiers"));
    }
    let row = sqlx::query(
        "SELECT c.code, c.name, c.land, c.plan, u.name::text AS owner FROM castles c LEFT JOIN users u ON u.id = c.user_id WHERE c.code = $1",
    )
    .bind(code.trim().to_uppercase())
    .fetch_optional(&app.db)
    .await?
    .ok_or_else(|| Failure::not_found("castle"))?;
    let Stored(plan): Stored<CastlePlan> = row.try_get("plan")?;
    let config = config(plan.land, controller::HUMAN).ok_or_else(|| Failure::not_found("castle"))?;
    let castle = Besieged {
        code: row.try_get("code")?,
        name: row.try_get("name")?,
        owner: row.try_get("owner")?,
    };
    let seat = |slot, user, name, look, difficulty| MatchPlayer {
        slot,
        user,
        name,
        look,
        partner: None,
        office: Office::default(),
        team: slot,
        color: slot,
        personality: 0,
        difficulty,
    };
    let players = vec![
        seat(ARMY, Some(person.id), person.name, person.look, 0),
        seat(CASTLE, None, castle.name.clone(), Look::default(), 3),
    ];
    let opening = opening(&plan, side, &troops);
    Ok(Setup {
        info: MatchInfo {
            id: Uuid::now_v7(),
            mode: Mode::Custom,
            style: Style::Siege,
            ranked: false,
            map: config[3] as u8,
            size: config[0] as u16,
            you: None,
            players,
            spectators: false,
            castle: Some(castle),
        },
        config,
        opening,
        attack: Some(Attack { side, troops }),
        public: false,
        guests: Vec::new(),
        room: None,
    })
}

/// Notes that an attack has begun.
pub async fn begin(tx: &mut PgTransaction<'_>, setup: &Setup) -> sqlx::Result<()> {
    let (Some(castle), Some(attack)) = (&setup.info.castle, &setup.attack) else {
        return Ok(());
    };
    sqlx::query(
        "INSERT INTO castle_attacks (match_id, castle, user_id, side, troops, men)
         SELECT $1, code, $3, $4, $5, $6 FROM castles WHERE code = $2",
    )
    .bind(setup.info.id)
    .bind(&castle.code)
    .bind(setup.info.players[usize::from(ARMY)].user)
    .bind(i16::from(attack.side))
    .bind(Stored(&attack.troops))
    .bind(men(&attack.troops))
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Writes down how an attack ended and what it says about the castle.
///
/// A castle that fell has fallen, whoever did it, except by its owner's own hand. That it held says something only when
/// somebody who can take a castle, as the castles of the lords prove, lost half of an army before it. So nobody lifts a
/// castle by sending a friend who walks away.
pub async fn end(tx: &mut PgTransaction<'_>, setup: &Setup, ending: &Ending) -> sqlx::Result<()> {
    let Some(castle) = &setup.info.castle else { return Ok(()) };
    if ending.reason == EndReason::Failed {
        return Ok(());
    }
    let army = ending.standings.iter().find(|standing| standing.slot == ARMY);
    sqlx::query(
        "UPDATE castle_attacks a SET fell = $2, ticks = $3, lost = $4,
            counts = c.user_id IS DISTINCT FROM a.user_id AND ($2 OR ($4 * 2 >= a.men AND
                EXISTS (SELECT FROM users u WHERE u.id = a.user_id AND NOT u.guest) AND
                EXISTS (SELECT FROM castle_attacks b JOIN castles l ON l.code = b.castle AND l.user_id IS NULL
                    WHERE b.user_id = a.user_id AND b.fell)))
         FROM castles c WHERE a.match_id = $1 AND c.code = a.castle",
    )
    .bind(setup.info.id)
    .bind(ending.winner_team == Some(ARMY))
    .bind(ending.ticks.min(g::CHALLENGE_TICKS as u32) as i32)
    .bind(army.map_or(0, |standing| standing.losses))
    .execute(&mut **tx)
    .await?;
    sqlx::query(
        "UPDATE castles c SET attempts = s.attempts, breaks = s.breaks, held = s.held, broken = c.broken OR s.best IS NOT NULL,
            survived = least(c.trial_ticks, s.best)
         FROM (SELECT count(*) FILTER (WHERE a.user_id IS DISTINCT FROM o.user_id) AS attempts,
                count(DISTINCT a.user_id) FILTER (WHERE a.counts AND a.fell) AS breaks,
                count(DISTINCT a.user_id) FILTER (WHERE a.counts AND NOT a.fell AND NOT EXISTS (
                    SELECT FROM castle_attacks b WHERE b.castle = a.castle AND b.user_id = a.user_id AND b.fell)) AS held,
                min(a.ticks) FILTER (WHERE a.counts AND a.fell) AS best
             FROM castle_attacks a JOIN castles o ON o.code = a.castle WHERE a.castle = $1 AND a.fell IS NOT NULL) s
         WHERE c.code = $1",
    )
    .bind(&castle.code)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use simulation_host::{Limits, WasmEngine};

    fn lords() -> Vec<LordCastle> {
        serde_json::from_str(include_str!("castles.json")).unwrap()
    }

    #[test]
    fn the_lords_try_a_castle_and_the_rules_refuse_a_false_one() {
        let wasm = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../build/sod.wasm"));
        let engine = WasmEngine::new(&wasm.expect("run tools/scripts/build-engine.sh first"), Limits::default()).unwrap();
        let scorpion = lords().remove(0).plan;
        let results = trial(&engine, &scorpion).unwrap().unwrap();
        assert_eq!(results.len(), 12);
        assert!(
            results.iter().all(|trial| trial.fell),
            "the first castle is for beginners: {results:?}"
        );

        let refused = |change: fn(&mut CastlePlan)| {
            let mut plan = scorpion.clone();
            change(&mut plan);
            trial(&engine, &plan).unwrap().is_none()
        };
        assert!(refused(|plan| plan.land = 200), "no such land");
        assert!(refused(|plan| plan.buildings.clear()), "no keep");
        assert!(refused(|plan| plan.men[0][4] = 9), "no such duty");
        assert!(refused(|plan| plan.men[0][1] = 255), "outside the yard");
        assert!(refused(|plan| plan.men = vec![plan.men[0]; 2]), "two men on one tile");
    }
}
