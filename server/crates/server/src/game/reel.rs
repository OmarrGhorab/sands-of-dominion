//! The delayed stream for spectators. It is encoded once and shared, and starts afresh every half minute so that people
//! can join or catch up there.
use super::pace::Pace;
use crate::outbox::Outbox;
use axum::body::Bytes;
use protocol::{delta, wire::ServerFrame};
use simulation_host::{OBSERVER, Result, Simulation};
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

/// Five views a second.
pub const EVERY_TICKS: u32 = 4;
const KEY_EVERY: u32 = 150;
const IN_FLIGHT: usize = 20;

struct Shot {
    number: u32,
    key: bool,
    at: Instant,
    frame: Bytes,
}

pub struct Reel {
    delay: Duration,
    shots: VecDeque<Shot>,
    base: Vec<i32>,
    last: u32,
}

pub struct Watcher {
    pub conn: u64,
    pub out: Outbox,
    pub pace: Pace,
    next: Option<u32>,
}

impl Watcher {
    pub fn new(conn: u64, out: Outbox) -> Self {
        Self {
            conn,
            out,
            pace: Pace::new(5, Instant::now()),
            next: None,
        }
    }
}

impl Reel {
    pub fn new(delay: Duration) -> Self {
        Self {
            delay,
            shots: VecDeque::new(),
            base: Vec::new(),
            last: 0,
        }
    }

    pub fn record(&mut self, sim: &mut dyn Simulation, now: Instant) -> Result<()> {
        let key = self.last.is_multiple_of(KEY_EVERY);
        self.shoot(sim, key, now)?;
        // Keep everything from the newest key shot that is old enough to start from.
        let start = self.shots.iter().rposition(|shot| shot.key && shot.at + self.delay <= now);
        self.shots.drain(..start.unwrap_or(0));
        Ok(())
    }

    fn shoot(&mut self, sim: &mut dyn Simulation, key: bool, now: Instant) -> Result<()> {
        let view = sim.view(OBSERVER, key)?;
        if key {
            self.base.clear();
        }
        self.last += 1;
        let frame = ServerFrame::View {
            number: self.last,
            base: if key { 0 } else { self.last - 1 },
            payload: delta::encode(&self.base, &view)?,
        };
        self.base = view;
        self.shots.push_back(Shot {
            number: self.last,
            key,
            at: now,
            frame: frame.encode().into(),
        });
        Ok(())
    }

    pub fn play(&self, watcher: &mut Watcher, now: Instant) {
        let first = self.shots.front().map_or(0, |shot| shot.number);
        if watcher.next.is_none_or(|next| next < first) {
            let start = self.shots.iter().rev().find(|shot| shot.key && shot.at + self.delay <= now);
            watcher.next = start.map(|shot| shot.number);
        }
        let Some(next) = watcher.next else { return };
        let ready = self
            .shots
            .iter()
            .skip((next - first) as usize)
            .take_while(|shot| shot.at + self.delay <= now);
        for shot in ready {
            if watcher.pace.in_flight() >= IN_FLIGHT {
                return;
            }
            watcher.out.binary(shot.frame.clone());
            watcher.pace.sent(shot.number, now);
            watcher.next = Some(shot.number + 1);
        }
    }

    /// The match is over, so nothing is secret any more: everyone sees how it ended.
    pub fn finale(&mut self, sim: &mut dyn Simulation, watchers: &[Watcher]) -> Result<()> {
        self.shoot(sim, true, Instant::now())?;
        if let Some(shot) = self.shots.back() {
            watchers.iter().for_each(|watcher| watcher.out.binary(shot.frame.clone()));
        }
        Ok(())
    }
}
