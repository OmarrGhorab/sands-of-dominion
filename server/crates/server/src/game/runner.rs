//! One running match, on its own thread. The simulation is the only judge; this loop keeps time, passes commands in and
//! views out, and writes down what is needed to repeat or resume the match.
use super::{
    pace::Pace,
    record::{Recorder, Resume, Setup},
    reel::{self, Reel, Watcher},
    settlement::{Ending, Standing},
};
use crate::{config::MatchConfig, outbox::Outbox};
use protocol::{
    delta,
    generated::{TICKS_PER_SECOND, command, player, reject, view_header},
    messages::{EndReason, MatchState, Missing, ServerMessage},
    view::Layout,
    wire::{ClientFrame, ServerFrame},
};
use simulation_host::{OBSERVER, Result, Simulation, UNDECIDED};
use std::{
    collections::BTreeSet,
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
        mpsc::{Receiver, RecvTimeoutError},
    },
    time::{Duration, Instant},
};

pub const TICK: Duration = Duration::from_millis(1000 / TICKS_PER_SECOND as u64);
/// A match this far behind gives up the lost time instead of rushing to catch up.
const MAX_LAG: Duration = Duration::from_millis(250);
/// The careful builder, who loses nothing while the player is away.
const STEWARD_PERSONALITY: i32 = 1;
const STEWARD_DIFFICULTY: i32 = 2;
const LOG_EVERY: u32 = TICKS_PER_SECOND;
const CHECKSUM_EVERY: u32 = 200;

pub enum Input {
    Attach {
        conn: u64,
        slot: Option<u8>,
        out: Outbox,
    },
    Detach {
        conn: u64,
    },
    Frame {
        conn: u64,
        frame: ClientFrame,
    },
    Resign {
        slot: u8,
    },
    VotePause {
        slot: u8,
        pause: bool,
    },
    /// Save everything and stop. The match resumes when the server is back.
    Shutdown,
}

/// A player's connection.
struct Link {
    conn: u64,
    out: Outbox,
    pace: Pace,
    /// The view sent last. WebSockets deliver in order, so the client has it when the next one arrives.
    base: Vec<i32>,
    number: u32,
}

struct Seat {
    slot: u8,
    link: Option<Link>,
    /// Since when nobody is connected.
    missing: Option<Instant>,
    /// Surrendered or fallen. May keep watching.
    out: bool,
    /// The place has been reported.
    settled: bool,
    /// The simulation rules for this player until they return.
    steward: bool,
}

pub struct Runner {
    pub sim: Box<dyn Simulation>,
    pub setup: Setup,
    config: MatchConfig,
    inputs: Receiver<Input>,
    recorder: Recorder,
    /// Share of a core this match uses, in thousandths.
    load: Arc<AtomicU32>,
    tick: u32,
    seats: Vec<Seat>,
    watchers: Vec<Watcher>,
    reel: Option<Reel>,
    loading: Option<Instant>,
    paused: Option<Instant>,
    pause_left: Duration,
    votes: BTreeSet<u8>,
    winner: i32,
    busy: Duration,
}

enum Flow {
    Continue,
    Stop,
}

impl Runner {
    pub fn new(
        sim: Box<dyn Simulation>,
        setup: Setup,
        config: MatchConfig,
        inputs: Receiver<Input>,
        recorder: Recorder,
        load: Arc<AtomicU32>,
    ) -> Self {
        let humans = setup.info.players.iter().filter(|player| player.user.is_some());
        let seats = humans.map(|player| Seat {
            slot: player.slot,
            link: None,
            missing: None,
            out: false,
            settled: false,
            steward: false,
        });
        Self {
            seats: seats.collect(),
            reel: setup.info.spectators.then(|| Reel::new(config.spectator_delay)),
            watchers: Vec::new(),
            loading: Some(Instant::now() + config.loading),
            paused: None,
            pause_left: config.max_pause,
            votes: BTreeSet::new(),
            winner: UNDECIDED,
            busy: Duration::ZERO,
            tick: 0,
            sim,
            setup,
            config,
            inputs,
            recorder,
            load,
        }
    }

    /// Repeats the recorded commands after the last checkpoint.
    pub fn resume(&mut self, resume: Resume) -> Result<()> {
        self.tick = resume.from_tick;
        let mut rest = resume.log.iter().skip(resume.applied).peekable();
        loop {
            while let Some(entry) = rest.next_if(|entry| entry.tick == self.tick) {
                self.sim.command(entry.player.into(), &entry.words)?;
            }
            if self.tick >= resume.to_tick {
                break;
            }
            self.sim.step()?;
            self.tick += 1;
        }
        for entry in &resume.log {
            if entry.words[0] == command::SURRENDER {
                self.retire(entry.player);
            }
            if entry.words[0] == command::AUTOPILOT
                && let Some(seat) = self.seats.iter_mut().find(|seat| seat.slot == entry.player)
            {
                seat.steward = entry.words[1] != 0;
            }
        }
        self.recorder.resume(resume);
        // Nobody waits while loading for those who had already lost.
        self.report_fallen(true)
    }

    fn retire(&mut self, slot: u8) {
        if let Some(seat) = self.seats.iter_mut().find(|seat| seat.slot == slot) {
            seat.out = true;
            seat.missing = None;
        }
    }

    pub fn run(mut self) {
        let ending = match self.play() {
            Ok(Some(reason)) => self.ending(reason),
            Ok(None) => {
                self.suspend();
                return;
            }
            Err(error) => {
                tracing::error!(id = %self.setup.info.id, tick = self.tick, error = format!("{error:#}"), "match failed");
                Ok(Ending::failed(self.tick, &self.setup))
            }
        };
        let ending = ending.unwrap_or_else(|error| {
            tracing::error!(id = %self.setup.info.id, error = format!("{error:#}"), "the last view failed");
            Ending::failed(self.tick, &self.setup)
        });
        self.recorder.finish(ending);
    }

    /// Returns why the match ended, or `None` when the server is shutting down.
    fn play(&mut self) -> Result<Option<EndReason>> {
        let mut due = Instant::now();
        self.announce();
        loop {
            loop {
                let input = match due.checked_duration_since(Instant::now()) {
                    Some(wait) => self.inputs.recv_timeout(wait),
                    // Behind schedule: still take what has arrived, so commands never wait for a quiet moment.
                    None => self.inputs.try_recv().map_err(|_| RecvTimeoutError::Timeout),
                };
                match input {
                    Ok(input) => {
                        if let Flow::Stop = self.handle(input)? {
                            return Ok(None);
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return Ok(None),
                }
            }
            let now = Instant::now();
            self.keep_order(now)?;
            let running = self.loading.is_none() && self.paused.is_none();
            if running {
                self.advance(now)?;
            }
            self.send_views(running, now)?;
            if let Some(reason) = self.verdict() {
                return Ok(Some(reason));
            }
            self.report_fallen(false)?;
            self.account(now);
            due += TICK;
            if now.saturating_duration_since(due) > MAX_LAG {
                metrics::counter!("sod_match_lag_total").increment(1);
                due = now;
            }
        }
    }

    fn handle(&mut self, input: Input) -> Result<Flow> {
        match input {
            Input::Attach { conn, slot, out } => self.attach(conn, slot, out)?,
            Input::Detach { conn } => {
                self.watchers.retain(|watcher| watcher.conn != conn);
                if let Some(seat) = self
                    .seats
                    .iter_mut()
                    .find(|seat| seat.link.as_ref().is_some_and(|l| l.conn == conn))
                {
                    seat.link = None;
                    self.votes.remove(&seat.slot);
                    self.announce();
                }
            }
            Input::Frame { conn, frame } => self.frame(conn, frame)?,
            Input::Resign { slot } => self.surrender(slot)?,
            Input::VotePause { slot, pause } => self.vote(slot, pause),
            Input::Shutdown => return Ok(Flow::Stop),
        }
        Ok(Flow::Continue)
    }

    fn attach(&mut self, conn: u64, slot: Option<u8>, out: Outbox) -> Result<()> {
        if let Some(slot) = slot {
            self.set_steward(slot, false)?;
        }
        let mut info = self.setup.info.clone();
        info.you = slot;
        let delay = if slot.is_some() {
            0
        } else {
            self.config.spectator_delay.as_secs() as u32
        };
        out.json(&ServerMessage::MatchJoined { info, delay });
        match slot.and_then(|slot| self.seats.iter_mut().find(|seat| seat.slot == slot)) {
            Some(seat) => {
                seat.missing = None;
                seat.link = Some(Link {
                    conn,
                    out,
                    pace: Pace::new(self.config.view_rate, Instant::now()),
                    base: Vec::new(),
                    number: 0,
                });
            }
            None => self.watchers.push(Watcher::new(conn, out)),
        }
        self.announce();
        Ok(())
    }

    fn frame(&mut self, conn: u64, frame: ClientFrame) -> Result<()> {
        let now = Instant::now();
        let running = self.loading.is_none() && self.paused.is_none();
        let seat = self
            .seats
            .iter_mut()
            .find(|seat| seat.link.as_ref().is_some_and(|link| link.conn == conn));
        let Some((seat, link)) = seat.and_then(|seat| Some((seat.slot, seat.link.as_mut()?))) else {
            if let (ClientFrame::Ack { view }, Some(watcher)) = (frame, self.watchers.iter_mut().find(|w| w.conn == conn)) {
                watcher.pace.acknowledged(view, now);
            }
            return Ok(());
        };
        let player = u32::from(seat);
        match frame {
            ClientFrame::Ack { view } => link.pace.acknowledged(view, now),
            ClientFrame::Commands { seq, commands } => {
                for (i, words) in commands.into_iter().enumerate() {
                    let code = if running {
                        let code = self.sim.command(player, &words)?;
                        self.recorder.command(self.tick, seat, words);
                        code
                    } else {
                        reject::NOT_AVAILABLE as u32
                    };
                    metrics::counter!("sod_commands_total", "accepted" => if code == 0 { "yes" } else { "no" }).increment(1);
                    let seq = seq.wrapping_add(i as u32);
                    link.out.binary(ServerFrame::Reply { seq, code }.encode());
                }
            }
            ClientFrame::Inspect { seq, building } => {
                let words = self.sim.inspect(player, building)?;
                link.out.binary(ServerFrame::Inspected { seq, words }.encode());
            }
            ClientFrame::CheckBuild {
                seq,
                kind,
                x,
                y,
                rotation,
            } => {
                let code = self.sim.check_build(player, kind, x, y, rotation)?;
                link.out.binary(ServerFrame::Reply { seq, code }.encode());
            }
            // Answered by the socket itself.
            ClientFrame::Ping { .. } => {}
        }
        Ok(())
    }

    fn surrender(&mut self, slot: u8) -> Result<()> {
        if self.seats.iter().any(|seat| seat.slot == slot && !seat.out) {
            let words = vec![command::SURRENDER, 0, 0, 0, 0, 0];
            self.sim.command(slot.into(), &words)?;
            self.recorder.command(self.tick, slot, words);
            self.retire(slot);
            self.announce();
        }
        Ok(())
    }

    /// Hands a realm to the simulation's own ruler while its player is away, or back to the player.
    fn set_steward(&mut self, slot: u8, steward: bool) -> Result<()> {
        let Some(seat) = self
            .seats
            .iter_mut()
            .find(|seat| seat.slot == slot && !seat.out && seat.steward != steward)
        else {
            return Ok(());
        };
        seat.steward = steward;
        seat.missing = None;
        let lord = if steward { STEWARD_PERSONALITY + 1 } else { 0 };
        let words = vec![command::AUTOPILOT, lord, STEWARD_DIFFICULTY, 0, 0, 0];
        self.sim.command(slot.into(), &words)?;
        self.recorder.command(self.tick, slot, words);
        Ok(())
    }

    fn vote(&mut self, slot: u8, pause: bool) {
        let may = self
            .seats
            .iter()
            .any(|seat| seat.slot == slot && seat.link.is_some() && !seat.out);
        if !may || self.loading.is_some() || pause && self.pause_left.is_zero() {
            return;
        }
        if pause == self.paused.is_some() {
            self.votes.remove(&slot);
        } else {
            self.votes.insert(slot);
        }
        if self.votes.len() >= self.votes_needed() {
            self.votes.clear();
            self.set_paused(pause);
        }
        self.announce();
    }

    fn set_paused(&mut self, pause: bool) {
        let now = Instant::now();
        if let Some(since) = self.paused.take() {
            self.pause_left = self.pause_left.saturating_sub(now - since);
        }
        self.paused = pause.then_some(now);
    }

    fn votes_needed(&self) -> usize {
        self.seats.iter().filter(|seat| seat.link.is_some() && !seat.out).count() / 2 + 1
    }

    /// Deadlines: loading, pausing, and players who do not come back.
    fn keep_order(&mut self, now: Instant) -> Result<()> {
        if let Some(deadline) = self.loading
            && (now >= deadline || self.seats.iter().all(|seat| seat.link.is_some() || seat.out))
        {
            self.loading = None;
            self.announce();
        }
        if self.paused.is_some_and(|since| now - since >= self.pause_left) {
            self.set_paused(false);
            self.votes.clear();
            self.announce();
        }
        if self.loading.is_some() {
            return Ok(());
        }
        let mut changed = false;
        for seat in self
            .seats
            .iter_mut()
            .filter(|seat| seat.link.is_none() && !seat.out && !seat.steward && seat.missing.is_none())
        {
            seat.missing = Some(now);
            changed = true;
        }
        if changed {
            self.announce();
        }
        let expired = self
            .seats
            .iter()
            .filter(|seat| seat.missing.is_some_and(|since| now - since >= self.config.grace));
        // Duels and ranked matches are decided by who is there. Elsewhere a steward keeps the match worth playing.
        let expired: Vec<_> = expired.map(|seat| seat.slot).collect();
        let forfeits = self.setup.info.ranked
            || self.setup.info.players.len() <= 2
            || self.seats.iter().all(|seat| seat.link.is_none() || seat.out);
        for slot in &expired {
            if forfeits {
                self.surrender(*slot)?;
            } else {
                self.set_steward(*slot, true)?;
            }
        }
        if !expired.is_empty() {
            self.announce();
        }
        // Stewards do not play on among themselves once the last player has gone for good. Looking only now and then
        // leaves the simulation time to name the winner when that player has just surrendered.
        if self.tick.is_multiple_of(CHECKSUM_EVERY)
            && self
                .seats
                .iter()
                .all(|seat| seat.link.is_none() && (seat.out || seat.steward))
        {
            let stewards: Vec<_> = self.seats.iter().filter(|seat| seat.steward).map(|seat| seat.slot).collect();
            for slot in stewards {
                self.surrender(slot)?;
            }
        }
        Ok(())
    }

    fn advance(&mut self, now: Instant) -> Result<()> {
        self.sim.step()?;
        metrics::histogram!("sod_tick_seconds").record(now.elapsed().as_secs_f64());
        self.tick += 1;
        if self.tick.is_multiple_of(LOG_EVERY) {
            self.recorder.flush(self.tick);
        }
        if self.tick.is_multiple_of(CHECKSUM_EVERY) {
            self.recorder.checksum(self.tick, self.sim.checksum()?);
        }
        if self.tick.is_multiple_of(self.config.checkpoint_ticks) {
            self.checkpoint()?;
        }
        Ok(())
    }

    fn checkpoint(&mut self) -> Result<()> {
        let started = Instant::now();
        self.recorder.flush(self.tick);
        self.recorder.checkpoint(self.tick, self.sim.save()?);
        metrics::histogram!("sod_checkpoint_seconds").record(started.elapsed().as_secs_f64());
        Ok(())
    }

    fn send_views(&mut self, running: bool, now: Instant) -> Result<()> {
        // An overloaded match keeps its clock and sends fewer views.
        let floor = match self.busy.as_millis() {
            0..25 => 1,
            25..40 => 2,
            _ => 4,
        };
        let mut looked = false;
        for seat in &mut self.seats {
            let Some(link) = &mut seat.link else { continue };
            let first = link.base.is_empty();
            if first || running && link.pace.due(self.tick, floor, now) {
                let view = link.send(self.sim.as_mut(), seat.slot, now)?;
                self.winner = view[view_header::WINNER_TEAM];
                looked = true;
            }
        }
        if !running {
            return Ok(());
        }
        if let Some(reel) = &mut self.reel {
            if self.tick.is_multiple_of(reel::EVERY_TICKS) {
                reel.record(self.sim.as_mut(), now)?;
            }
            self.watchers.iter_mut().for_each(|watcher| reel.play(watcher, now));
        }
        if !looked && self.tick.is_multiple_of(LOG_EVERY) {
            // Nobody is connected, so nobody misses the events this view consumes.
            let slot = self.seats.first().map_or(OBSERVER, |seat| seat.slot.into());
            self.winner = self.sim.view(slot, false)?[view_header::WINNER_TEAM];
        }
        Ok(())
    }

    /// Sets those free whose place is decided. Without a connection a player is looked at once a second, or if `all` is
    /// set.
    fn report_fallen(&mut self, all: bool) -> Result<()> {
        let idle = all || self.tick.is_multiple_of(LOG_EVERY);
        let mut fallen = Vec::new();
        let mut places = Vec::new();
        for seat in self.seats.iter_mut().filter(|seat| !seat.settled) {
            let looked;
            let view = match &seat.link {
                Some(link) if !link.base.is_empty() => &link.base,
                // Nobody sees the events that this view consumes.
                _ if idle => {
                    looked = self.sim.view(seat.slot.into(), false)?;
                    &looked
                }
                _ => continue,
            };
            let players = view[Layout::of(view)?.players].as_chunks().0;
            let Some(standing) = players
                .get(usize::from(seat.slot))
                .map(|record| Standing::read(seat.slot, record))
            else {
                continue;
            };
            if standing.place == 0 {
                continue;
            }
            seat.settled = true;
            seat.out = true;
            seat.missing = None;
            places = players
                .iter()
                .map(|record: &[i32; player::WORDS]| record[player::PLACE] as u8)
                .collect();
            fallen.push(standing);
        }
        if fallen.is_empty() {
            return Ok(());
        }
        self.recorder.fallen(Ending {
            reason: EndReason::Conquest,
            winner_team: None,
            ticks: self.tick,
            places,
            standings: fallen,
        });
        self.votes
            .retain(|slot| self.seats.iter().any(|seat| seat.slot == *slot && !seat.out));
        self.announce();
        Ok(())
    }

    fn verdict(&self) -> Option<EndReason> {
        if self.winner != UNDECIDED {
            Some(EndReason::Conquest)
        } else if self.seats.iter().all(|seat| seat.out) {
            Some(EndReason::Abandoned)
        } else if self.tick >= self.config.max_ticks {
            Some(EndReason::TimeLimit)
        } else {
            None
        }
    }

    fn account(&mut self, started: Instant) {
        let took = started.elapsed();
        metrics::histogram!("sod_match_loop_seconds").record(took.as_secs_f64());
        self.busy = (self.busy * 15 + took) / 16;
        self.load
            .store((self.busy.as_micros() * 1000 / TICK.as_micros()) as u32, Ordering::Relaxed);
    }

    /// Tells everyone about loading, pauses, votes and missing players.
    fn announce(&self) {
        let grace = self.config.grace;
        let missing = self
            .seats
            .iter()
            .filter(|seat| seat.link.is_none() && !seat.out && !seat.steward)
            .map(|seat| Missing {
                slot: seat.slot,
                seconds: grace
                    .saturating_sub(seat.missing.map_or(Duration::ZERO, |since| since.elapsed()))
                    .as_secs() as u32,
            });
        let message = ServerMessage::MatchState {
            state: MatchState {
                loading: self.loading.is_some(),
                paused: self.paused.is_some(),
                votes: self.votes.iter().copied().collect(),
                votes_needed: self.votes_needed() as u8,
                missing: missing.collect(),
            },
        };
        let links = self.seats.iter().filter_map(|seat| seat.link.as_ref());
        links
            .map(|link| &link.out)
            .chain(self.watchers.iter().map(|w| &w.out))
            .for_each(|out| out.json(&message));
    }

    /// Shows everyone the final state and reads the results from it.
    fn ending(&mut self, reason: EndReason) -> Result<Ending> {
        let now = Instant::now();
        for seat in &mut self.seats {
            if let Some(link) = &mut seat.link {
                link.send(self.sim.as_mut(), seat.slot, now)?;
            }
        }
        if let Some(reel) = &mut self.reel {
            reel.finale(self.sim.as_mut(), &self.watchers)?;
        }
        let view = self.sim.view(OBSERVER, true)?;
        let records = &view[Layout::of(&view)?.players];
        let standing = |(slot, record): (usize, &[i32; player::WORDS])| Standing::read(slot as u8, record);
        let standings: Vec<Standing> = records.as_chunks().0.iter().enumerate().map(standing).collect();
        self.recorder.checksum(self.tick, self.sim.checksum()?);
        Ok(Ending {
            reason,
            winner_team: (reason == EndReason::Conquest).then_some(self.winner as u8),
            ticks: self.tick,
            places: standings.iter().map(|standing| standing.place).collect(),
            standings,
        })
    }

    fn suspend(&mut self) {
        if let Err(error) = self.checkpoint() {
            tracing::error!(id = %self.setup.info.id, error = format!("{error:#}"), "could not save the match on shutdown");
        }
        let links = self.seats.iter().filter_map(|seat| seat.link.as_ref());
        links.for_each(|link| link.out.json(&ServerMessage::Restarting));
    }
}

impl Link {
    fn send(&mut self, sim: &mut dyn Simulation, slot: u8, now: Instant) -> Result<&[i32]> {
        let full = self.base.is_empty();
        let view = sim.view(slot.into(), full)?;
        let encoding = Instant::now();
        let payload = delta::encode(&self.base, &view)?;
        let frame = ServerFrame::View {
            number: self.number + 1,
            base: if full { 0 } else { self.number },
            payload,
        };
        let bytes = frame.encode();
        metrics::histogram!("sod_view_encode_seconds").record(encoding.elapsed().as_secs_f64());
        metrics::histogram!("sod_view_bytes").record(bytes.len() as f64);
        self.out.binary(bytes);
        self.number += 1;
        self.pace.sent(self.number, now);
        self.base = view;
        Ok(&self.base)
    }
}
