//! What a match changes for those who played it: place, rating, statistics and rewards. Whoever falls is settled at once,
//! so nobody waits for the end of a match they have lost.
use super::record::Setup;
use crate::{
    generated as g,
    progression::{self, Feat, Merit},
    rating::{Rating, Result as Score},
};
use anyhow::Result;
use protocol::{
    generated::{TICKS_PER_SECOND, player},
    messages::{EndReason, MatchPlayer, Mode, Outcome, PlayerResult, RatingChange, Reward},
};
use sqlx::PgTransaction;
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

pub struct Standing {
    pub slot: u8,
    /// 0 while undecided.
    pub place: u8,
    pub score: i32,
    pub kills: i32,
    pub losses: i32,
    pub buildings_lost: i32,
    pub conquests: i32,
}

impl Standing {
    /// From a view that shows everything about this player.
    pub fn read(slot: u8, record: &[i32; player::WORDS]) -> Self {
        Self {
            slot,
            place: record[player::PLACE] as u8,
            score: record[player::SCORE],
            kills: record[player::KILLS],
            losses: record[player::LOSSES],
            buildings_lost: record[player::BUILDINGS_LOST],
            conquests: record[player::CONQUESTS],
        }
    }
}

/// How far a match has been decided: for those who have just fallen, or for everyone at the end.
pub struct Ending {
    pub reason: EndReason,
    pub winner_team: Option<u8>,
    pub ticks: u32,
    /// Of every player, by slot.
    pub places: Vec<u8>,
    pub standings: Vec<Standing>,
}

impl Ending {
    pub fn failed(ticks: u32, setup: &Setup) -> Self {
        let standing = |slot| Standing {
            slot,
            place: 0,
            score: 0,
            kills: 0,
            losses: 0,
            buildings_lost: 0,
            conquests: 0,
        };
        Self {
            reason: EndReason::Failed,
            winner_team: None,
            ticks,
            places: vec![0; setup.info.players.len()],
            standings: setup.info.players.iter().map(|player| standing(player.slot)).collect(),
        }
    }

    fn outcome(&self, place: u8) -> Outcome {
        match place {
            1 => Outcome::Victory,
            0 if self.reason != EndReason::Abandoned => Outcome::Draw,
            _ => Outcome::Defeat,
        }
    }

    fn place(&self, slot: u8) -> u8 {
        self.places.get(usize::from(slot)).copied().unwrap_or(0)
    }
}

/// 1 against those who fell earlier, 0 against those who lasted longer. Whoever has no place still stands.
fn versus(mine: u8, theirs: u8) -> f64 {
    let rank = |place: u8| place.max(1);
    match rank(mine).cmp(&rank(theirs)) {
        std::cmp::Ordering::Less => 1.0,
        std::cmp::Ordering::Equal => 0.5,
        std::cmp::Ordering::Greater => 0.0,
    }
}

/// How much one of several results says. Ten realms that share one afternoon are not nine matches: with this, the first
/// of ten gains about twice what a duel gives, and the middle stays where it was.
fn share(rivals: usize) -> f64 {
    1.0 / (rivals.max(1) as f64).sqrt()
}

/// The first meetings of a day count in full, and every later one half of the one before. Friends who pass victories to
/// each other soon move nothing.
fn freshness(meetings: i64) -> f64 {
    let stale = (meetings + 1 - i64::from(g::RANKED_FULL_MEETINGS)).clamp(0, 60);
    0.5f64.powi(stale as i32)
}

/// One player's part, as it was told to them.
pub struct Settlement {
    pub user: Uuid,
    pub result: PlayerResult,
    pub reward: Reward,
}

#[derive(sqlx::FromRow)]
struct Seat {
    slot: i16,
    /// Above 0 for the partner in a shared castle.
    chair: i16,
    /// Empty for computer lords and for deleted accounts.
    user_id: Option<Uuid>,
    settled: bool,
    start_rating: Option<f64>,
    start_deviation: Option<f64>,
}

impl Seat {
    /// What this player was worth when the match began.
    fn start(&self) -> Rating {
        let fresh = Rating::default();
        Rating {
            rating: self.start_rating.unwrap_or(fresh.rating),
            deviation: self.start_deviation.unwrap_or(fresh.deviation),
            ..fresh
        }
    }
}

/// Writes down what has been decided, once for each player: a second report about somebody changes nothing.
pub async fn settle(tx: &mut PgTransaction<'_>, setup: &Setup, ending: &Ending) -> Result<Vec<Settlement>> {
    // One at a time, so two matches that end together cannot overwrite each other's ratings.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('settlements'))")
        .execute(&mut **tx)
        .await?;
    let seats: Vec<Seat> = sqlx::query_as(
        "SELECT slot, chair, user_id, outcome IS NOT NULL AS settled, start_rating, start_deviation FROM match_players
         WHERE match_id = $1 ORDER BY slot, chair",
    )
    .bind(setup.info.id)
    .fetch_all(&mut **tx)
    .await?;
    let failed = ending.reason == EndReason::Failed;
    let mut settlements = Vec::new();
    for seat in seats.iter().filter(|seat| !seat.settled) {
        let find = |standing: &&Standing| i16::from(standing.slot) == seat.slot;
        let Some(standing) = ending.standings.iter().find(find) else {
            continue;
        };
        let mut result = PlayerResult {
            slot: standing.slot,
            place: standing.place,
            outcome: ending.outcome(standing.place),
            score: standing.score,
            kills: standing.kills,
            losses: standing.losses,
            buildings_lost: standing.buildings_lost,
            conquests: standing.conquests,
            rating: None,
        };
        let mut reward = Reward::default();
        if let Some(user) = seat.user_id.filter(|_| !failed) {
            let before = Merit::of(&mut **tx, user).await?;
            let mut games = 0;
            if setup.info.ranked {
                let (change, rated) = rate(tx, setup, ending, &seats, standing.slot, user).await?;
                result.rating = Some(change);
                games = rated;
            }
            count(tx, user, &result, ending.ticks).await?;
            let feat = feat(setup, ending, &result);
            reward = progression::reward(tx, user, before, &feat).await?;
            reward.ranked_games = games;
            reward.achievements = achievements(tx, user, setup, ending, &seats, &result, &reward).await?;
            settlements.push(Settlement {
                user,
                result: result.clone(),
                reward: reward.clone(),
            });
        }
        sqlx::query(
            "UPDATE match_players SET outcome = $3, score = $4, kills = $5, losses = $6, buildings_lost = $7,
                rating_before = $8, rating_after = $9, place = $10, conquests = $11, experience = $12
             WHERE match_id = $1 AND slot = $2 AND chair = $13",
        )
        .bind(setup.info.id)
        .bind(seat.slot)
        .bind(outcome_name(result.outcome))
        .bind(result.score)
        .bind(result.kills)
        .bind(result.losses)
        .bind(result.buildings_lost)
        .bind(result.rating.map(|change| change.before))
        .bind(result.rating.map(|change| change.after))
        .bind(i16::from(result.place))
        .bind(result.conquests)
        .bind(reward.experience)
        .bind(seat.chair)
        .execute(&mut **tx)
        .await?;
    }
    Ok(settlements)
}

/// Everyone's part in a match that is over, whenever it was settled.
pub async fn results(tx: &mut PgTransaction<'_>, id: Uuid) -> Result<Vec<PlayerResult>> {
    type Row = (i16, i16, String, i32, i32, i32, i32, i32, Option<i32>, Option<i32>);
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT slot, place, outcome, score, kills, losses, buildings_lost, conquests, rating_before, rating_after
         FROM match_players WHERE match_id = $1 AND chair = 0 ORDER BY slot",
    )
    .bind(id)
    .fetch_all(&mut **tx)
    .await?;
    let result = |(slot, place, outcome, score, kills, losses, buildings_lost, conquests, before, after): Row| {
        Ok(PlayerResult {
            slot: slot as u8,
            place: place as u8,
            outcome: serde_json::from_value(outcome.into())?,
            score,
            kills,
            losses,
            buildings_lost,
            conquests,
            rating: Option::zip(before, after).map(|(before, after)| RatingChange { before, after }),
        })
    };
    rows.into_iter().map(result).collect()
}

fn outcome_name(outcome: Outcome) -> &'static str {
    match outcome {
        Outcome::Victory => "victory",
        Outcome::Defeat => "defeat",
        Outcome::Draw => "draw",
    }
}

fn team(setup: &Setup, slot: u8) -> Option<u8> {
    setup
        .info
        .players
        .iter()
        .find(|player| player.slot == slot)
        .map(|player| player.team)
}

/// The people on each other side.
fn rivals(setup: &Setup, slot: u8) -> BTreeMap<u8, Vec<&MatchPlayer>> {
    let own = team(setup, slot);
    let mut sides: BTreeMap<u8, Vec<&MatchPlayer>> = BTreeMap::new();
    for player in &setup.info.players {
        if player.user.is_some() && Some(player.team) != own {
            sides.entry(player.team).or_default().push(player);
        }
    }
    sides
}

fn feat(setup: &Setup, ending: &Ending, result: &PlayerResult) -> Feat {
    let rivals = rivals(setup, result.slot);
    let fell_earlier = |side: &&Vec<&MatchPlayer>| versus(result.place, ending.place(side[0].slot)) == 1.0;
    Feat {
        minutes: (ending.ticks / (TICKS_PER_SECOND * 60)) as i32,
        rivals: rivals.len() as i32,
        outlasted: rivals.values().filter(fell_earlier).count() as i32,
        kills: result.kills,
        conquests: result.conquests,
        victory: result.outcome == Outcome::Victory,
        ranked: setup.info.ranked,
        private: setup.room.is_some() && !setup.public,
    }
}

/// The player meets every other side as if it were one opponent: a victory over those who fell earlier, a defeat by those
/// who lasted longer. Returns the change and the rated matches of this season.
async fn rate(
    tx: &mut PgTransaction<'_>,
    setup: &Setup,
    ending: &Ending,
    seats: &[Seat],
    slot: u8,
    user: Uuid,
) -> Result<(RatingChange, i32)> {
    let mode = setup.info.mode;
    let old = current_rating(&mut **tx, user, mode).await?;
    let met: HashMap<Uuid, i64> = sqlx::query_as(
        "SELECT other.user_id, count(*) FROM match_players me
         JOIN matches m ON m.id = me.match_id AND m.ranked AND m.started_at > now() - interval '24 hours'
         JOIN match_players other ON other.match_id = me.match_id AND other.team <> me.team AND other.user_id IS NOT NULL
         WHERE me.user_id = $1 AND me.match_id <> $2 AND me.outcome IS NOT NULL GROUP BY other.user_id",
    )
    .bind(user)
    .bind(setup.info.id)
    .fetch_all(&mut **tx)
    .await?
    .into_iter()
    .collect();
    let sides = rivals(setup, slot);
    let mine = ending.place(slot);
    let versus_side = |side: &Vec<&MatchPlayer>| {
        let worth = |player: &&MatchPlayer| {
            let seat = seats.iter().find(|seat| seat.slot == i16::from(player.slot));
            seat.map_or_else(Rating::default, Seat::start)
        };
        let fresh = |player: &&MatchPlayer| freshness(player.user.and_then(|user| met.get(&user)).copied().unwrap_or(0));
        Score {
            opponent: Rating::team(&side.iter().map(worth).collect::<Vec<_>>()),
            score: versus(mine, ending.place(side[0].slot)),
            weight: share(sides.len()) * side.iter().map(fresh).sum::<f64>() / side.len() as f64,
        }
    };
    let new = old.update(&sides.values().map(versus_side).collect::<Vec<_>>());
    let games: i32 = sqlx::query_scalar(
        "INSERT INTO rankings (season_id, mode, user_id, rating, deviation, volatility, games, victories)
         VALUES ((SELECT max(id) FROM seasons), $1, $2, $3, $4, $5, 1, $6)
         ON CONFLICT (season_id, mode, user_id) DO UPDATE SET rating = $3, deviation = $4, volatility = $5,
            games = rankings.games + 1, victories = rankings.victories + $6,
            peak = CASE WHEN rankings.games + 1 >= $7 THEN greatest(rankings.peak, $3) END
         RETURNING games",
    )
    .bind(mode.name())
    .bind(user)
    .bind(new.rating)
    .bind(new.deviation)
    .bind(new.volatility)
    .bind(i32::from(ending.outcome(mine) == Outcome::Victory))
    .bind(g::RANKED_PLACEMENT_MATCHES)
    .fetch_one(&mut **tx)
    .await?;
    let change = RatingChange {
        before: old.rating.round() as i32,
        after: new.rating.round() as i32,
    };
    Ok((change, games))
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

async fn count(tx: &mut PgTransaction<'_>, user: Uuid, result: &PlayerResult, ticks: u32) -> Result<()> {
    sqlx::query(
        "UPDATE player_statistics SET matches = matches + 1, victories = victories + ($2 = 'victory')::int,
            defeats = defeats + ($2 = 'defeat')::int, draws = draws + ($2 = 'draw')::int, kills = kills + $3,
            losses = losses + $4, buildings_lost = buildings_lost + $5, seconds_played = seconds_played + $6
         WHERE user_id = $1",
    )
    .bind(user)
    .bind(outcome_name(result.outcome))
    .bind(result.kills)
    .bind(result.losses)
    .bind(result.buildings_lost)
    .bind((ticks / TICKS_PER_SECOND) as i32)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn achievements(
    tx: &mut PgTransaction<'_>,
    user: Uuid,
    setup: &Setup,
    ending: &Ending,
    seats: &[Seat],
    result: &PlayerResult,
    reward: &Reward,
) -> Result<Vec<String>> {
    let mut earned = Vec::new();
    let rivals = rivals(setup, result.slot);
    // Practice against the computer does not count.
    if result.outcome == Outcome::Victory && !rivals.is_empty() && ending.reason == EndReason::Conquest {
        let victories: i32 = sqlx::query_scalar("SELECT victories FROM player_statistics WHERE user_id = $1")
            .bind(user)
            .fetch_one(&mut **tx)
            .await?;
        let own = team(setup, result.slot);
        let allies = setup.info.players.iter().filter(|player| Some(player.team) == own);
        let friends = allies.flat_map(MatchPlayer::people).count();
        earned.push("online_first_victory");
        earned.extend((victories >= 10).then_some("online_ten_victories"));
        earned.extend((victories >= 100).then_some("online_hundred_victories"));
        earned.extend((friends > 1).then_some("online_team_victory"));
        earned.extend((rivals.len() >= 5).then_some("online_last_realm"));
        let giant = |rating: RatingChange| {
            let others = seats.iter().filter(|seat| team(setup, seat.slot as u8) != own);
            others
                .filter_map(|seat| seat.start_rating)
                .any(|other| other >= f64::from(rating.before + 200))
        };
        earned.extend(result.rating.is_some_and(giant).then_some("online_giant_slayer"));
    }
    earned.extend(result.rating.map(|_| "online_ranked_debut"));
    earned.extend(reward.full_week.then_some("online_full_week"));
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

#[cfg(test)]
mod tests {
    use super::*;

    /// What a settled player among `realms` equals gains for a place.
    fn gain(realms: u8, place: u8, meetings: i64) -> f64 {
        let settled = Rating {
            deviation: 60.0,
            ..Rating::default()
        };
        let results: Vec<Score> = (1..=realms)
            .filter(|other| *other != place)
            .map(|other| Score {
                opponent: settled,
                score: versus(place, other),
                weight: share(usize::from(realms) - 1) * freshness(meetings),
            })
            .collect();
        settled.update(&results).rating - settled.rating
    }

    #[test]
    fn the_longer_a_realm_stands_the_more_it_gains() {
        let gains: Vec<f64> = (1..=10).map(|place| gain(10, place, 0)).collect();
        assert!(gains.is_sorted_by(|a, b| a > b), "{gains:?}");
        assert!((24.0..32.0).contains(&gains[0]), "{gains:?}");
        assert!(gains[4].abs() < 5.0 && (gains[0] + gains[9]).abs() < 0.5, "{gains:?}");
        let duel = gain(2, 1, 0);
        assert!(gains[0] > 1.5 * duel && gains[0] < 4.0 * duel, "{duel} {gains:?}");
    }

    #[test]
    fn the_same_rivals_soon_give_nothing() {
        assert_eq!([0, 1, 2, 3, 4].map(freshness), [1.0, 1.0, 1.0, 0.5, 0.25]);
        assert_eq!(gain(2, 1, 2), gain(2, 1, 0));
        assert!(gain(2, 1, 12) < 0.05);
        assert!(gain(2, 1, 500).is_finite());
    }

    #[test]
    fn whoever_still_stands_is_ahead() {
        assert_eq!([versus(4, 0), versus(0, 4), versus(0, 0), versus(1, 2)], [0.0, 1.0, 0.5, 1.0]);
    }
}
