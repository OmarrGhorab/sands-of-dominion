//! Levels, weekly missions, and the banners and titles they open. data/progression.json holds every number.
use crate::{App, error, extract::User, generated as g};
use anyhow::Result;
use axum::extract::State;
use protocol::{api, messages::MissionProgress, messages::Reward};
use sqlx::{PgExecutor, PgTransaction};
use std::{
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

/// What a mission adds up.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Counts {
    Matches,
    Minutes,
    Ranked,
    /// Matches of six or more realms.
    Large,
    Kills,
    Conquests,
    Outlasted,
    Victories,
    UpperHalf,
    /// Among the last three of six or more.
    Podiums,
    RankedUpperHalf,
    RankedVictories,
}

#[derive(Clone, Copy, Debug)]
pub struct Mission {
    pub key: &'static str,
    pub counts: Counts,
    pub goal: i32,
    pub experience: i32,
}

/// What opens a banner or a title.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unlock {
    Always,
    Level(i32),
    /// Weeks with every mission done.
    Weeks(i32),
    /// An index into `TIERS`, reached in any season.
    Tier(usize),
}

pub fn level(experience: i32) -> i32 {
    let (mut level, mut rest) = (1, experience);
    loop {
        let needed = g::LEVEL_FIRST + g::LEVEL_STEP * (level - 1);
        if level >= g::LEVEL_TOP || rest < needed {
            return level;
        }
        rest -= needed;
        level += 1;
    }
}

/// Everything that opens rewards.
#[derive(Clone, Copy, Debug, Default, PartialEq, sqlx::FromRow)]
pub struct Merit {
    pub experience: i32,
    pub full_weeks: i32,
    /// The best rating of any season, counted from the end of its placement matches.
    pub peak: Option<f64>,
}

impl Merit {
    /// Fails for somebody who has no account any more.
    pub async fn of<'e>(db: impl PgExecutor<'e>, user: Uuid) -> sqlx::Result<Self> {
        sqlx::query_as(
            "SELECT experience, full_weeks, (SELECT max(peak) FROM rankings WHERE user_id = $1) AS peak
             FROM player_profiles WHERE user_id = $1",
        )
        .bind(user)
        .fetch_one(db)
        .await
    }

    fn opens(&self, unlock: Unlock) -> bool {
        match unlock {
            Unlock::Always => true,
            Unlock::Level(needed) => level(self.experience) >= needed,
            Unlock::Weeks(needed) => self.full_weeks >= needed,
            Unlock::Tier(tier) => self.peak.is_some_and(|peak| peak.round() as i32 >= g::TIERS[tier]),
        }
    }

    pub fn may_fly(&self, banner: i16) -> bool {
        let unlock = usize::try_from(banner).ok().and_then(|i| g::BANNERS.get(i));
        unlock.is_some_and(|unlock| self.opens(*unlock))
    }

    /// Everybody may go without a title.
    pub fn may_bear(&self, title: &str) -> bool {
        title.is_empty() || g::TITLES.iter().any(|(key, unlock)| *key == title && self.opens(*unlock))
    }
}

/// What one player did in one match. Rivals are the other sides with a person among them: outlasting computer lords is
/// practice.
#[derive(Clone, Copy, Debug, Default)]
pub struct Feat {
    pub minutes: i32,
    pub rivals: i32,
    /// Rivals who fell earlier.
    pub outlasted: i32,
    pub kills: i32,
    pub conquests: i32,
    pub victory: bool,
    pub ranked: bool,
    /// Among people who arranged to meet.
    pub private: bool,
}

impl Feat {
    /// A match that is over before it began, or had nobody to beat, earns nothing.
    fn counts(&self) -> bool {
        self.minutes >= g::EXPERIENCE_MINIMUM_MINUTES && self.rivals > 0
    }

    fn conquests(&self) -> i32 {
        self.conquests.min(self.rivals)
    }

    pub fn experience(&self) -> i32 {
        if !self.counts() {
            return 0;
        }
        let earned = self.minutes.min(g::EXPERIENCE_MINUTES) * g::EXPERIENCE_PER_MINUTE
            + g::EXPERIENCE_OUTLASTING * self.outlasted / self.rivals
            + g::EXPERIENCE_CONQUEST * self.conquests();
        if self.private {
            earned * g::EXPERIENCE_PRIVATE_PERCENT / 100
        } else {
            earned
        }
    }

    fn adds(&self, counts: Counts) -> i32 {
        if !self.counts() || self.private {
            return 0;
        }
        let large = self.rivals >= 5;
        let upper_half = self.outlasted * 2 >= self.rivals;
        match counts {
            Counts::Matches => 1,
            Counts::Minutes => self.minutes,
            Counts::Ranked => self.ranked.into(),
            Counts::Large => large.into(),
            Counts::Kills => self.kills,
            Counts::Conquests => self.conquests(),
            Counts::Outlasted => self.outlasted,
            Counts::Victories => self.victory.into(),
            Counts::UpperHalf => upper_half.into(),
            Counts::Podiums => (large && self.outlasted >= self.rivals - 2).into(),
            Counts::RankedUpperHalf => (self.ranked && upper_half).into(),
            Counts::RankedVictories => (self.ranked && self.victory).into(),
        }
    }
}

const DAY: u64 = 24 * 3600;
/// 1 January 1970 was a Thursday, and weeks begin on Monday at midnight, UTC.
const TO_MONDAY: u64 = 3;

fn this_week() -> i32 {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs());
    ((seconds / DAY + TO_MONDAY) / 7) as i32
}

/// One mission of each kind, the same for everyone. The rows have lengths without a common factor, so that it takes more
/// than a year until a week repeats.
fn missions(week: i32) -> [Mission; 3] {
    g::MISSIONS.map(|row| row[week as usize % row.len()])
}

async fn progress<'e>(db: impl PgExecutor<'e>, user: Uuid, week: i32) -> sqlx::Result<Vec<MissionProgress>> {
    let rows: Vec<(String, i32)> =
        sqlx::query_as("SELECT mission, progress FROM weekly_missions WHERE user_id = $1 AND week = $2")
            .bind(user)
            .bind(week)
            .fetch_all(db)
            .await?;
    let of = |mission: Mission| {
        let progress = rows
            .iter()
            .find(|(key, _)| key == mission.key)
            .map_or(0, |(_, progress)| *progress);
        MissionProgress {
            mission: mission.key.into(),
            progress,
            done: progress >= mission.goal,
        }
    };
    Ok(missions(week).map(of).into())
}

/// `GET /api/me/missions`
pub async fn week(State(app): State<Arc<App>>, user: User) -> error::Result<axum::Json<api::Week>> {
    let week = this_week();
    Ok(axum::Json(api::Week {
        missions: progress(&app.db, user.id, week).await?,
        renews: ((week as u64 + 1) * 7 - TO_MONDAY) as i64 * DAY as i64 * 1000,
    }))
}

/// Adds a match to somebody's experience and missions. `before` is what they had before it was rated.
pub async fn reward(tx: &mut PgTransaction<'_>, user: Uuid, before: Merit, feat: &Feat) -> Result<Reward> {
    let week = this_week();
    let experience = feat.experience();
    let mut total = experience;
    let mut moved = Vec::new();
    let old = progress(&mut **tx, user, week).await?;
    let mut done = old.iter().filter(|mission| mission.done).count();
    for (mission, old) in missions(week).iter().zip(&old) {
        let progress = mission.goal.min(old.progress + feat.adds(mission.counts));
        if progress == old.progress {
            continue;
        }
        sqlx::query(
            "INSERT INTO weekly_missions (user_id, week, mission, progress) VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, week, mission) DO UPDATE SET progress = $4",
        )
        .bind(user)
        .bind(week)
        .bind(mission.key)
        .bind(progress)
        .execute(&mut **tx)
        .await?;
        if progress == mission.goal {
            done += 1;
            total += mission.experience;
        }
        moved.push(MissionProgress {
            mission: mission.key.into(),
            progress,
            done: progress == mission.goal,
        });
    }
    let full_week = done == old.len() && moved.iter().any(|mission| mission.done);
    if full_week {
        total += g::EXPERIENCE_FULL_WEEK;
    }
    sqlx::query("UPDATE player_profiles SET experience = experience + $2, full_weeks = full_weeks + $3 WHERE user_id = $1")
        .bind(user)
        .bind(total)
        .bind(i32::from(full_week))
        .execute(&mut **tx)
        .await?;
    let after = Merit::of(&mut **tx, user).await?;
    let opened = |unlock: &Unlock| after.opens(*unlock) && !before.opens(*unlock);
    Ok(Reward {
        experience,
        before: before.experience,
        after: after.experience,
        missions: moved,
        full_week,
        banners: (0i16..)
            .zip(&g::BANNERS)
            .filter(|(_, unlock)| opened(unlock))
            .map(|(i, _)| i)
            .collect(),
        titles: g::TITLES
            .iter()
            .filter(|(_, unlock)| opened(unlock))
            .map(|(key, _)| (*key).into())
            .collect(),
        ..Reward::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn levels_take_longer_and_longer() {
        let second = g::LEVEL_FIRST;
        let third = second + g::LEVEL_FIRST + g::LEVEL_STEP;
        assert_eq!([0, second - 1, second, third - 1, third].map(level), [1, 1, 2, 2, 3]);
        assert_eq!(level(i32::MAX), g::LEVEL_TOP);
    }

    #[test]
    fn a_match_pays_for_time_rivals_and_conquests() {
        let best = Feat {
            minutes: 40,
            rivals: 9,
            outlasted: 9,
            conquests: 2,
            ..Feat::default()
        };
        assert_eq!(best.experience(), 400 + 300 + 100);
        let arranged = Feat { private: true, ..best };
        assert_eq!((arranged.experience(), arranged.adds(Counts::Matches)), (400, 0));
        // Neither a quick surrender nor practice against the computer is worth repeating.
        assert_eq!(Feat { minutes: 4, ..best }.experience(), 0);
        let practice = Feat {
            rivals: 0,
            outlasted: 0,
            ..best
        };
        assert_eq!((practice.experience(), practice.adds(Counts::Kills)), (0, 0));
    }

    #[test]
    fn the_upper_half_is_half_of_the_realms() {
        let fifth = Feat {
            minutes: 30,
            rivals: 9,
            outlasted: 5,
            ..Feat::default()
        };
        let sixth = Feat { outlasted: 4, ..fifth };
        assert_eq!([fifth, sixth].map(|feat| feat.adds(Counts::UpperHalf)), [1, 0]);
        let third = Feat { outlasted: 7, ..fifth };
        assert_eq!([third, fifth].map(|feat| feat.adds(Counts::Podiums)), [1, 0]);
    }

    #[test]
    fn weeks_bring_different_missions() {
        let of = |week| missions(week).map(|mission| mission.key);
        let year: std::collections::BTreeSet<_> = (2900..2952).map(of).collect();
        assert_eq!(year.len(), 52);
    }

    #[test]
    fn rewards_open_with_merit() {
        let (nobody, tier) = (Merit::default(), g::TIERS[2]);
        assert!(nobody.may_fly(0) && nobody.may_bear(""));
        assert!(!nobody.may_fly(-1) && !nobody.may_fly(g::BANNERS.len() as i16) && !nobody.may_bear("king of kings"));
        let golden = Merit {
            peak: Some(f64::from(tier)),
            ..nobody
        };
        for (title, unlock) in g::TITLES {
            assert_eq!(golden.may_bear(title), unlock == Unlock::Tier(2), "{title}");
        }
    }
}
