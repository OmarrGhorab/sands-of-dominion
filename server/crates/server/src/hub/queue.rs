//! Matchmaking. Players meet others of a similar rating, and the longer they wait the less similar it has to be. A
//! free-for-all waits for a full table at first, and later starts with fewer.
use protocol::messages::{Mode, Person};
use std::time::{Duration, Instant};
use uuid::Uuid;

const START_RANGE: f64 = 75.0;
const RANGE_PER_SECOND: f64 = 8.0;
/// Realms a free-for-all starts with once somebody has waited this long.
const SMALLER_TABLES: [(Duration, usize); 2] = [(Duration::from_secs(120), 4), (Duration::from_secs(60), 6)];

#[derive(Clone, Debug)]
pub struct Waiting {
    pub person: Person,
    pub mode: Mode,
    pub ranked: bool,
    pub rating: f64,
    pub since: Instant,
}

impl Waiting {
    /// The fewest players this one would start with.
    fn needed(&self, now: Instant) -> usize {
        let waited = now.duration_since(self.since);
        let smaller = SMALLER_TABLES
            .iter()
            .find(|(after, _)| self.mode == Mode::FreeForAll && waited >= *after);
        smaller.map_or(self.mode.players(), |(_, players)| *players)
    }

    fn range(&self, now: Instant) -> f64 {
        START_RANGE + RANGE_PER_SECOND * now.duration_since(self.since).as_secs_f64()
    }

    /// Both must accept the distance, so a newcomer is not pulled into a match only the other one is desperate for.
    fn accepts(&self, other: &Self, now: Instant) -> bool {
        let distance = (self.rating - other.rating).abs();
        // After a minute the one who waited decides for both, or the best and worst players would never play.
        let patient = |a: &Self| now.duration_since(a.since) >= Duration::from_secs(60) && distance <= a.range(now);
        distance <= self.range(now).min(other.range(now)) || patient(self) || patient(other)
    }
}

#[derive(Default)]
pub struct Queue {
    waiting: Vec<Waiting>,
}

impl Queue {
    pub fn join(&mut self, entry: Waiting) {
        self.leave(entry.person.id);
        self.waiting.push(entry);
    }

    pub fn leave(&mut self, user: Uuid) -> bool {
        let before = self.waiting.len();
        self.waiting.retain(|entry| entry.person.id != user);
        self.waiting.len() < before
    }

    /// How many wait for the same kind of match, and how many it takes now.
    pub fn outlook(&self, entry: &Waiting, now: Instant) -> (usize, usize) {
        let same = |other: &&Waiting| other.mode == entry.mode && other.ranked == entry.ranked;
        let needed = self.waiting.iter().filter(same).map(|other| other.needed(now)).min();
        (self.waiting.iter().filter(same).count(), needed.unwrap_or(0))
    }

    pub fn iter(&self) -> impl Iterator<Item = &Waiting> {
        self.waiting.iter()
    }

    /// Removes and returns complete groups, each sorted by rating. Whoever waits longest is served first.
    pub fn take_groups(&mut self, now: Instant) -> Vec<Vec<Waiting>> {
        let mut groups = Vec::new();
        for mode in Mode::QUEUED {
            for ranked in [false, true] {
                while let Some(group) = self.group(mode, ranked, now) {
                    self.waiting
                        .retain(|entry| !group.iter().any(|member| member.person.id == entry.person.id));
                    groups.push(group);
                }
            }
        }
        groups
    }

    fn group(&self, mode: Mode, ranked: bool, now: Instant) -> Option<Vec<Waiting>> {
        let pool: Vec<&Waiting> = self.waiting.iter().filter(|e| e.mode == mode && e.ranked == ranked).collect();
        for first in &pool {
            let mut near: Vec<&&Waiting> = pool
                .iter()
                .filter(|other| other.person.id != first.person.id && first.accepts(other, now))
                .collect();
            near.sort_by(|a, b| (a.rating - first.rating).abs().total_cmp(&(b.rating - first.rating).abs()));
            let mut group: Vec<&Waiting> = vec![first];
            for other in near {
                if group.len() < mode.players() && group.iter().all(|member| member.accepts(other, now)) {
                    group.push(other);
                }
            }
            if group.len() >= first.needed(now) {
                let mut group: Vec<Waiting> = group.into_iter().cloned().collect();
                group.sort_by(|a, b| b.rating.total_cmp(&a.rating));
                return Some(group);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::{super::room::tests::person, *};

    fn queue(ratings: &[f64], mode: Mode, since: Instant) -> Queue {
        let mut queue = Queue::default();
        for (i, rating) in ratings.iter().enumerate() {
            queue.join(Waiting {
                person: person(i as u128),
                mode,
                ranked: true,
                rating: *rating,
                since,
            });
        }
        queue
    }

    #[test]
    fn the_closest_ratings_meet() {
        let now = Instant::now();
        let groups = queue(&[1500.0, 1560.0, 1510.0, 1990.0], Mode::OneVsOne, now).take_groups(now);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].iter().map(|w| w.rating).collect::<Vec<_>>(), [1510.0, 1500.0]);
    }

    #[test]
    fn waiting_widens_the_search() {
        let start = Instant::now();
        let mut queue = queue(&[1500.0, 1800.0], Mode::OneVsOne, start);
        assert!(queue.take_groups(start + Duration::from_secs(20)).is_empty());
        assert_eq!(queue.take_groups(start + Duration::from_secs(30)).len(), 1);
        assert_eq!(queue.iter().count(), 0);
    }

    #[test]
    fn modes_and_ranked_queues_stay_apart() {
        let now = Instant::now();
        let mut queue = queue(&[1500.0], Mode::OneVsOne, now);
        for (i, (mode, ranked)) in [(Mode::OneVsOne, false), (Mode::TwoVsTwo, true)].into_iter().enumerate() {
            let person = person(10 + i as u128);
            queue.join(Waiting {
                person,
                mode,
                ranked,
                rating: 1500.0,
                since: now,
            });
        }
        assert!(queue.take_groups(now + Duration::from_secs(600)).is_empty());
        queue.join(Waiting {
            person: person(10),
            mode: Mode::OneVsOne,
            ranked: true,
            rating: 1500.0,
            since: now,
        });
        assert_eq!(queue.take_groups(now).len(), 1);
    }

    #[test]
    fn a_free_for_all_starts_smaller_after_a_while() {
        let start = Instant::now();
        let after = |players: usize, seconds: u64| {
            let mut queue = queue(&vec![1500.0; players], Mode::FreeForAll, start);
            let now = start + Duration::from_secs(seconds);
            let needed = queue.outlook(&queue.waiting[0], now).1;
            (needed, queue.take_groups(now).first().map(Vec::len))
        };
        assert_eq!(after(12, 0), (10, Some(10)));
        assert_eq!(after(9, 59), (10, None));
        assert_eq!(after(9, 60), (6, Some(9)));
        assert_eq!(after(5, 60), (6, None));
        assert_eq!(after(4, 120), (4, Some(4)));
        assert_eq!(after(3, 3600), (4, None));
    }

    #[test]
    fn a_full_lobby_forms_from_eight() {
        let now = Instant::now();
        let ratings: Vec<f64> = (0..9).map(|i| 1500.0 + f64::from(i) * 5.0).collect();
        let groups = queue(&ratings, Mode::FourVsFour, now).take_groups(now);
        assert_eq!(groups[0].len(), 8);
    }
}
