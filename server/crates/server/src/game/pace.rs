//! Decides when a connection gets its next view.
//!
//! The browser acknowledges every view it has decoded. Too many unacknowledged views mean the network or the browser
//! is behind, so the next one waits. Nothing is lost by waiting: the simulation keeps collecting events and changed
//! tiles until the viewer's next view.
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

/// Ticks between views: 20, 10 or 5 views a second.
const STEPS: [u32; 3] = [1, 2, 4];
/// Views in flight that are still fine, for each step. All allow a round trip of about 600 ms.
const WINDOW: [usize; 3] = [12, 6, 3];
const SKIPS_BEFORE_SLOWER: u32 = 3;
const CALM_BEFORE_FASTER: Duration = Duration::from_secs(10);

pub struct Pace {
    step: usize,
    fastest: usize,
    skips: u32,
    calm_since: Instant,
    sent: VecDeque<(u32, Instant)>,
}

impl Pace {
    pub fn new(views_per_second: u32, now: Instant) -> Self {
        let fastest = match views_per_second {
            20 => 0,
            10 => 1,
            _ => 2,
        };
        Self {
            step: fastest.max(1),
            fastest,
            skips: 0,
            calm_since: now,
            sent: VecDeque::new(),
        }
    }

    /// Whether to make a view on this tick. `floor` is the least number of ticks an overloaded match allows.
    pub fn due(&mut self, tick: u32, floor: u32, now: Instant) -> bool {
        if !tick.is_multiple_of(STEPS[self.step].max(floor)) {
            return false;
        }
        if self.sent.len() >= WINDOW[self.step] {
            self.skips += 1;
            self.calm_since = now;
            metrics::counter!("sod_views_skipped_total").increment(1);
            if self.skips >= SKIPS_BEFORE_SLOWER && self.step < STEPS.len() - 1 {
                self.step += 1;
                self.skips = 0;
            }
            return false;
        }
        self.skips = 0;
        if self.step > self.fastest && now.duration_since(self.calm_since) >= CALM_BEFORE_FASTER {
            self.step -= 1;
            self.calm_since = now;
        }
        true
    }

    pub fn sent(&mut self, number: u32, now: Instant) {
        self.sent.push_back((number, now));
    }

    pub fn acknowledged(&mut self, number: u32, now: Instant) {
        while let Some((_, at)) = self.sent.pop_front_if(|(sent, _)| *sent <= number) {
            metrics::histogram!("sod_view_round_trip_seconds").record(now.duration_since(at).as_secs_f64());
        }
    }

    pub fn in_flight(&self) -> usize {
        self.sent.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Plays ten minutes of ticks. `delay(second)` is the round trip, `None` while nothing arrives.
    fn views_in_each_second(seconds: u32, delay: impl Fn(u32) -> Option<u32>) -> Vec<u32> {
        let start = Instant::now();
        let mut pace = Pace::new(20, start);
        let mut flying: VecDeque<(u32, u32)> = VecDeque::new();
        let (mut number, mut counts) = (0, vec![0; seconds as usize]);
        for tick in 0..seconds * 20 {
            let now = start + Duration::from_millis(50) * tick;
            let second = tick / 20;
            if let Some(delay) = delay(second) {
                while let Some((arrived, _)) = flying.pop_front_if(|(_, at)| *at + delay / 50 <= tick) {
                    pace.acknowledged(arrived, now);
                }
            }
            if pace.due(tick, 1, now) {
                number += 1;
                pace.sent(number, now);
                flying.push_back((number, tick));
                counts[second as usize] += 1;
            }
        }
        counts
    }

    #[test]
    fn a_good_connection_rises_to_the_full_rate() {
        let counts = views_in_each_second(30, |_| Some(80));
        assert_eq!((counts[0], counts[29]), (10, 20));
    }

    #[test]
    fn a_stalled_connection_slows_down_and_recovers() {
        let counts = views_in_each_second(60, |second| (!(12..16).contains(&second)).then_some(100));
        assert_eq!(counts[11], 20);
        assert_eq!(counts[14], 0, "nothing is sent into a stall");
        assert!(counts[17] <= 10, "{counts:?}");
        assert_eq!(counts[59], 20);
    }

    #[test]
    fn a_distant_player_still_gets_a_steady_stream() {
        let counts = views_in_each_second(30, |_| Some(500));
        assert!(counts[2..].iter().all(|n| *n >= 9), "{counts:?}");
    }
}
