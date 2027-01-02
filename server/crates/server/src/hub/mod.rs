//! Everyone who is connected: rooms, matchmaking, presence, chat and the way into matches.
//!
//! One process owns this state, behind one lock that is never held while waiting for anything.
pub mod queue;
pub mod room;

use crate::{
    error::{ErrorCode, Failure, Result},
    game::{Handle, Input, Place, Setup, settlement::Settlement},
    outbox::{CLOSE_REFUSED, CLOSE_RESTART, Outbox},
    social::Circle,
};
use protocol::{
    api::{FriendState, LiveMatch, RoomSummary},
    generated::UNITS_PER_TILE,
    messages::{
        Channel, ClientMessage, LeftReason, Look, MatchInfo, MatchPlayer, MatchResult, Mode, Occupant, Person, Presence, Room,
        ServerMessage, Spot,
    },
    wire::ClientFrame,
};
use queue::{Queue, Waiting};
use room::Player;
use std::{
    collections::{HashMap, VecDeque},
    sync::{Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};
use tokio::sync::mpsc::UnboundedSender;
use uuid::Uuid;

const REMEMBERED_CHAT: usize = 5000;
const REPORTED_CHAT: usize = 30;

/// A room to write to Redis, or its code when it closed.
pub type RoomChange = std::result::Result<Room, String>;

pub struct Hub {
    state: Mutex<State>,
    /// How long a player who lost the connection keeps the slot.
    grace: Duration,
}

#[derive(Default)]
struct State {
    people: HashMap<Uuid, Connected>,
    rooms: HashMap<String, Room>,
    /// Where each member of a room is.
    room_of: HashMap<Uuid, String>,
    queue: Queue,
    matches: HashMap<Uuid, Live>,
    /// The match each player still fights in.
    match_of: HashMap<Uuid, Uuid>,
    /// Evidence for reports. Never stored unless someone files one.
    chat: VecDeque<(Uuid, String)>,
    changes: Option<UnboundedSender<RoomChange>>,
    connections: u64,
    closing: bool,
}

struct Connected {
    conn: u64,
    person: Person,
    rating: i32,
    latency: u16,
    out: Outbox,
    circle: Circle,
    presence: Presence,
    /// The match whose views this connection receives.
    attached: Option<Uuid>,
}

impl Connected {
    fn player(&self) -> Player {
        Player {
            person: self.person.clone(),
            rating: self.rating,
            latency: self.latency,
        }
    }
}

/// Thousandths of a core that a realm keeps busy once it has grown and is at war. Measured, see docs/NETWORK_PROTOCOL.md.
const REALM_LOAD: u32 = 11;

/// What matches with these loads and numbers of realms need, or will need when they have grown. A match costs half as much in
/// its first minutes, so counting only what it uses now would let in more than the machine can carry an hour later.
fn promised(matches: impl Iterator<Item = (u32, usize)>) -> u32 {
    matches.map(|(load, realms)| load.max(realms as u32 * REALM_LOAD)).sum()
}

struct Live {
    handle: Handle,
    setup: Setup,
    started: Instant,
    /// Since when a player receives no views.
    away: HashMap<Uuid, Instant>,
}

impl Live {
    fn place(&self, user: Uuid) -> Option<Place> {
        let find = |player: &MatchPlayer| {
            let chair = player.people().position(|person| person == user)?;
            Some(Place {
                slot: player.slot,
                chair,
            })
        };
        self.setup.info.players.iter().find_map(find)
    }

    fn people(&self) -> Vec<Uuid> {
        self.setup.info.players.iter().flat_map(MatchPlayer::people).collect()
    }

    fn info_for(&self, user: Uuid) -> MatchInfo {
        MatchInfo {
            you: self.place(user).map(|place| place.slot),
            ..self.setup.info.clone()
        }
    }
}

impl Hub {
    pub fn new(changes: UnboundedSender<RoomChange>, grace: Duration) -> Self {
        let state = State {
            changes: Some(changes),
            ..State::default()
        };
        Self {
            state: state.into(),
            grace,
        }
    }

    /// A panic under the lock is a bug in one request. The state is still consistent enough to go on for the others.
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Registers a connection. An older one of the same person is closed. Returns the connection's number.
    pub fn connect(&self, person: Person, rating: i32, circle: Circle, out: Outbox) -> Result<u64> {
        let mut state = self.lock();
        if state.closing {
            return Err(Failure::new(ErrorCode::Unavailable, "the server is restarting"));
        }
        let user = person.id;
        state.drop_connection(user, Some(ErrorCode::Replaced));
        state.connections += 1;
        let conn = state.connections;
        let room = state.room_of.get(&user).cloned();
        if let Some(code) = &room {
            state.change_room(code, |room| room::set_connected(room, user, true));
        }
        let current = state.match_of.get(&user).and_then(|id| state.matches.get(id));
        let away = current
            .and_then(|live| live.away.get(&user))
            .map_or(Duration::ZERO, Instant::elapsed);
        out.json(&ServerMessage::Welcome {
            user: person.clone(),
            room: room.and_then(|code| state.rooms.get(&code).cloned()),
            return_within: self.grace.saturating_sub(away).as_secs() as u32,
            current: current.map(|live| live.info_for(user)),
        });
        for friend in &circle.friends {
            if let Some(other) = state.people.get(friend) {
                out.json(&ServerMessage::Presence {
                    user: *friend,
                    presence: other.presence,
                });
            }
        }
        let connected = Connected {
            conn,
            person,
            rating,
            latency: 0,
            out,
            circle,
            presence: Presence::Offline,
            attached: None,
        };
        state.people.insert(user, connected);
        state.refresh_presence(user);
        Ok(conn)
    }

    pub fn set_latency(&self, user: Uuid, conn: u64, latency: u16) {
        let mut state = self.lock();
        let Some(person) = state.people.get_mut(&user).filter(|person| person.conn == conn) else {
            return;
        };
        // Small changes are noise, and every update goes to the whole room.
        if person.latency.abs_diff(latency) < 15 {
            return;
        }
        person.latency = latency;
        if let Some(code) = state.room_of.get(&user).cloned() {
            state.change_room(&code, |room| room::set_latency(room, user, latency));
        }
    }

    /// The socket closed. Returns whether a room waits for this person.
    pub fn disconnected(&self, user: Uuid, conn: u64) -> bool {
        let mut state = self.lock();
        if state.people.get(&user).is_none_or(|person| person.conn != conn) {
            return false;
        }
        state.drop_connection(user, None);
        state.room_of.contains_key(&user)
    }

    /// Ends a connection from the server's side.
    pub fn disconnect(&self, user: Uuid, why: ErrorCode) {
        let mut state = self.lock();
        state.drop_connection(user, Some(why));
        state.leave_room(user, LeftReason::Left);
    }

    /// Frees the seat of someone who did not come back.
    pub fn forget_absent(&self, user: Uuid) {
        let mut state = self.lock();
        if !state.people.contains_key(&user) && !state.match_of.contains_key(&user) {
            state.leave_room(user, LeftReason::Left);
        }
    }

    pub fn is_online(&self, user: Uuid) -> bool {
        self.lock().people.contains_key(&user)
    }

    pub fn set_circle(&self, user: Uuid, circle: Circle) {
        let mut state = self.lock();
        if let Some(person) = state.people.get_mut(&user) {
            person.circle = circle;
        }
    }

    /// Others see the change in the next room or match.
    pub fn set_look(&self, user: Uuid, look: &Look) {
        let mut state = self.lock();
        if let Some(person) = state.people.get_mut(&user) {
            person.person.look = look.clone();
        }
    }

    pub fn tell(&self, user: Uuid, message: &ServerMessage) {
        self.lock().tell(user, message);
    }

    /// Only friends may know who is online.
    pub fn presence_for(&self, state: FriendState, user: Uuid) -> Presence {
        match state {
            FriendState::Friends => self
                .lock()
                .people
                .get(&user)
                .map_or(Presence::Offline, |person| person.presence),
            _ => Presence::Offline,
        }
    }

    pub fn recent_chat(&self, user: Uuid) -> Vec<String> {
        let state = self.lock();
        let mut lines: Vec<String> = state
            .chat
            .iter()
            .rev()
            .filter(|(from, _)| *from == user)
            .take(REPORTED_CHAT)
            .map(|(_, text)| text.clone())
            .collect();
        lines.reverse();
        lines
    }

    pub fn counts(&self) -> (usize, usize) {
        let state = self.lock();
        (state.people.len(), state.matches.len())
    }

    /// Cores kept busy by all matches together, in thousandths.
    pub fn load(&self) -> u32 {
        self.lock().matches.values().map(|live| live.handle.load()).sum()
    }

    pub fn public_rooms(&self) -> Vec<RoomSummary> {
        let state = self.lock();
        let listed = state.rooms.values().filter(|room| room.settings.public);
        let mut rooms: Vec<RoomSummary> = listed
            .map(|room| {
                let (players, slots) = room::places(room);
                let seats = room.slots.iter().flat_map(|slot| [&slot.occupant, &slot.partner]);
                let host = seats.into_iter().find_map(|seat| match seat {
                    Occupant::Human { user, name, .. } if *user == room.host => Some(name.clone()),
                    _ => None,
                });
                RoomSummary {
                    code: room.code.clone(),
                    name: room.settings.name.clone(),
                    host: host.unwrap_or_default(),
                    style: room.settings.style,
                    start_scale: room.settings.start_scale,
                    playing: room.playing.is_some(),
                    map: room.settings.map,
                    size: room.settings.size,
                    players: players as u8,
                    slots: slots as u8,
                    spectators: room.settings.spectators,
                }
            })
            .collect();
        rooms.sort_by(|a, b| a.code.cmp(&b.code));
        rooms.truncate(200);
        rooms
    }

    pub fn live_matches(&self) -> Vec<LiveMatch> {
        let state = self.lock();
        let watchable = state
            .matches
            .values()
            .filter(|live| live.setup.public && live.setup.info.spectators);
        let mut matches: Vec<LiveMatch> = watchable
            .map(|live| LiveMatch {
                id: live.setup.info.id,
                mode: live.setup.info.mode,
                ranked: live.setup.info.ranked,
                map: live.setup.info.map,
                minutes: (live.started.elapsed().as_secs() / 60) as u32,
                players: live
                    .setup
                    .info
                    .players
                    .iter()
                    .filter(|p| p.user.is_some())
                    .flat_map(|p| std::iter::once(&p.name).chain(p.partner.iter().map(|partner| &partner.name)))
                    .cloned()
                    .collect(),
            })
            .collect();
        matches.sort_by_key(|live| std::cmp::Reverse(live.id));
        matches.truncate(200);
        matches
    }

    /// Everything a client may ask for that needs no database. `Start` returns the match to launch.
    pub fn handle(&self, user: Uuid, message: ClientMessage) -> Result<Option<Setup>> {
        let mut state = self.lock();
        let player = state.people.get(&user).map(Connected::player).ok_or_else(not_here)?;
        match message {
            ClientMessage::CreateRoom { settings, players } => {
                state.require_free(user)?;
                let code = std::iter::repeat_with(room::random_code).find(|code| !state.rooms.contains_key(code));
                let room = room::open(player, settings, players, code.expect("the iterator never ends"))?;
                state.leave_room(user, LeftReason::Left);
                state.room_of.insert(user, room.code.clone());
                let code = room.code.clone();
                state.rooms.insert(code.clone(), room);
                state.change_room(&code, |_| {});
            }
            ClientMessage::JoinRoom { code, spectate } => {
                state.require_free(user)?;
                let code = code.trim().to_uppercase();
                if state.room_of.get(&user) == Some(&code) {
                    return Ok(None);
                }
                let room = state.rooms.get_mut(&code).ok_or_else(|| Failure::not_found("room"))?;
                room::join(room, player, spectate)?;
                let playing = room.playing;
                state.leave_room(user, LeftReason::Left);
                let running = playing.and_then(|id| state.matches.get(&id)).map(|live| live.info_for(user));
                state.room_of.insert(user, code.clone());
                state.change_room(&code, |_| {});
                // Who comes to watch a running match can go straight in.
                if let Some(info) = running {
                    state.tell(user, &ServerMessage::MatchFound { info });
                }
            }
            ClientMessage::LeaveRoom => state.leave_room(user, LeftReason::Left),
            ClientMessage::UpdateRoom { settings } => state.try_room(user, |room| room::update(room, user, settings))?,
            ClientMessage::SetSlot { slot, occupant } => {
                state.try_room(user, |room| room::set_slot(room, user, slot, occupant))?;
            }
            ClientMessage::TakeSlot { slot } => state.try_room(user, |room| room::take_slot(room, player, slot))?,
            ClientMessage::ShareCastle { shared } => state.try_room(user, |room| room::share_castle(room, user, shared))?,
            ClientMessage::SetOffice { office } => state.try_room(user, |room| room::set_office(room, user, office))?,
            ClientMessage::SetBanner { slot, team, color } => {
                state.try_room(user, |room| room::set_banner(room, user, slot, team, color))?;
            }
            ClientMessage::Ready { ready } => state.try_room(user, |room| room::set_ready(room, user, ready))?,
            ClientMessage::Kick { user: other } => {
                let room = state.room(user)?;
                if room.host != user || other == user {
                    return Err(Failure::new(ErrorCode::Forbidden, "only the host may remove others"));
                }
                if !room::members(room).any(|member| member == other) {
                    return Err(Failure::not_found("player"));
                }
                state.leave_room(other, LeftReason::Kicked);
            }
            ClientMessage::Start => return room::start(state.room(user)?, user).map(Some),
            ClientMessage::Invite { user: other } => {
                let room = state.room(user)?;
                let message = ServerMessage::Invitation {
                    from: player.person,
                    code: room.code.clone(),
                    room: room.settings.name.clone(),
                };
                let friends = state.people.get(&user).is_some_and(|me| me.circle.friends.contains(&other));
                if !friends || !state.people.contains_key(&other) {
                    return Err(Failure::not_found("friend"));
                }
                state.tell(other, &message);
            }
            ClientMessage::LeaveQueue => {
                if state.queue.leave(user) {
                    state.tell(user, &ServerMessage::QueueLeft);
                }
            }
            ClientMessage::JoinMatch { id } => state.join_match(user, id)?,
            ClientMessage::LeaveMatch => state.detach(user),
            ClientMessage::Resign => {
                let (place, live) = state.fighting(user)?;
                live.handle.send(Input::Resign { place });
                state.match_of.remove(&user);
                state.refresh_presence(user);
            }
            ClientMessage::VotePause { pause } => {
                let (Place { slot, .. }, live) = state.fighting(user)?;
                live.handle.send(Input::VotePause { slot, pause });
            }
            // Muted players may call too: the words are the game's own.
            ClientMessage::Call { call, spot } => {
                let (Place { slot, .. }, live) = state.fighting(user)?;
                let info = &live.setup.info;
                if spot.is_some_and(|Spot { x, y }| x.max(y) >= u32::from(info.size) * UNITS_PER_TILE) {
                    return Err(Failure::invalid("that place is not on the map"));
                }
                let rules = |other: &Uuid| *other != user && state.match_of.get(other) == Some(&info.id);
                let here = |other: &Uuid| state.people.get(other).is_some_and(|person| person.attached == Some(info.id));
                let partner = info.players[usize::from(slot)]
                    .people()
                    .find(|other| rules(other) && here(other));
                let partner = partner.ok_or_else(|| Failure::not_found("partner"))?;
                state.pass_on(user, partner, &ServerMessage::Call { call, spot });
            }
            ClientMessage::Hello { .. }
            | ClientMessage::Chat { .. }
            | ClientMessage::JoinQueue { .. }
            | ClientMessage::Besiege { .. } => {
                return Err(Failure::invalid("not now"));
            }
        }
        Ok(None)
    }

    pub fn join_queue(&self, user: Uuid, mode: Mode, ranked: bool, rating: f64) -> Result<()> {
        let mut state = self.lock();
        state.require_free(user)?;
        if state.room_of.contains_key(&user) {
            return Err(Failure::new(ErrorCode::AlreadyPlaying, "leave the room first"));
        }
        let person = state.people.get(&user).map(|p| p.person.clone()).ok_or_else(not_here)?;
        state.queue.join(Waiting {
            person,
            mode,
            ranked,
            rating,
            since: Instant::now(),
        });
        state.report_queue(Instant::now());
        Ok(())
    }

    /// Somebody who is free to attack a castle now.
    pub fn free_person(&self, user: Uuid) -> Result<Person> {
        let mut state = self.lock();
        state.require_free(user)?;
        if state.room_of.contains_key(&user) {
            return Err(Failure::new(ErrorCode::AlreadyPlaying, "leave the room first"));
        }
        state.people.get(&user).map(|p| p.person.clone()).ok_or_else(not_here)
    }

    /// Forms matches from the queue. Call once a second.
    pub fn matchmake(&self) -> Vec<Setup> {
        let now = Instant::now();
        let mut state = self.lock();
        let groups = state.queue.take_groups(now);
        state.report_queue(now);
        let setup = |group: Vec<Waiting>| {
            let (mode, ranked) = (group[0].mode, group[0].ranked);
            room::matchmade(mode, ranked, group.into_iter().map(|waiting| waiting.person).collect())
        };
        groups.into_iter().map(setup).collect()
    }

    /// Delivers a line of chat. The caller has checked limits and mutes.
    pub fn chat(&self, user: Uuid, channel: Channel, text: String) -> Result<()> {
        let mut state = self.lock();
        let from = state.people.get(&user).map(|p| p.person.clone()).ok_or_else(not_here)?;
        let audience: Vec<Uuid> = if channel == Channel::Lobby {
            let free = state.people.values().filter(|person| person.presence == Presence::Online);
            free.map(|person| person.person.id).collect()
        } else if channel == Channel::Room {
            let room = state.room(user)?;
            if room.playing.is_some() && room.spectators.iter().any(|person| person.id == user) {
                return Err(Failure::new(ErrorCode::Forbidden, "spectators cannot chat during the match"));
            }
            room::members(room).collect()
        } else {
            let id = state
                .people
                .get(&user)
                .and_then(|p| p.attached)
                .ok_or_else(|| Failure::not_found("match"))?;
            let live = state.matches.get(&id).ok_or_else(|| Failure::not_found("match"))?;
            // Spectators know more than players, so they have no voice in the match.
            let Place { slot, .. } = live
                .place(user)
                .ok_or_else(|| Failure::new(ErrorCode::Forbidden, "spectators cannot chat here"))?;
            let team = live.setup.info.players[usize::from(slot)].team;
            let players = live.setup.info.players.iter();
            players
                .filter(|p| channel == Channel::Match || p.team == team)
                .flat_map(MatchPlayer::people)
                .collect()
        };
        if state.chat.len() >= REMEMBERED_CHAT {
            state.chat.pop_front();
        }
        state.chat.push_back((user, text.clone()));
        let message = ServerMessage::Chat { channel, from, text };
        for other in audience {
            state.pass_on(user, other, &message);
        }
        Ok(())
    }

    /// Passes a binary frame to the match this connection is attached to.
    pub fn frame(&self, user: Uuid, conn: u64, frame: ClientFrame) {
        let state = self.lock();
        let attached = state
            .people
            .get(&user)
            .filter(|person| person.conn == conn)
            .and_then(|person| person.attached);
        if let Some(live) = attached.and_then(|id| state.matches.get(&id)) {
            live.handle.send(Input::Frame { conn, frame });
        }
    }

    pub fn match_started(&self, setup: &Setup, handle: Handle) {
        let id = setup.info.id;
        let mut state = self.lock();
        if state.closing {
            handle.send(Input::Shutdown);
        }
        let live = Live {
            handle,
            setup: setup.clone(),
            started: Instant::now(),
            away: HashMap::new(),
        };
        let players = live.people();
        for user in players.iter().chain(&setup.guests) {
            state.queue.leave(*user);
            state.tell(
                *user,
                &ServerMessage::MatchFound {
                    info: live.info_for(*user),
                },
            );
        }
        state.matches.insert(id, live);
        for user in players {
            state.match_of.insert(user, id);
            state.refresh_presence(user);
        }
        if let Some(code) = &setup.room {
            state.change_room(code, |room| room.playing = Some(id));
        }
    }

    /// The players in these slots are done with a match that goes on. They may watch, or play elsewhere.
    pub fn settled(&self, id: Uuid, slots: &[u8], settlements: Vec<Settlement>) {
        let mut state = self.lock();
        let Some(live) = state.matches.get(&id) else { return };
        let setup = live.setup.clone();
        let players = setup.info.players.iter().filter(|player| slots.contains(&player.slot));
        for user in players.flat_map(MatchPlayer::people) {
            state.release(user, id);
        }
        state.tell_settled(&setup, settlements);
    }

    pub fn match_ended(&self, id: Uuid, result: MatchResult, settlements: Vec<Settlement>) {
        let mut state = self.lock();
        let Some(live) = state.matches.remove(&id) else { return };
        state.tell_settled(&live.setup, settlements);
        let message = ServerMessage::MatchEnded { id, result };
        let State { people, match_of, .. } = &mut *state;
        for (user, person) in people {
            let attached = person.attached == Some(id);
            if attached || match_of.get(user) == Some(&id) {
                person.out.json(&message);
            }
            if attached {
                person.attached = None;
            }
        }
        for user in live.people() {
            state.release(user, id);
        }
        if let Some(code) = &live.setup.room {
            state.change_room(code, |room| {
                room.playing = None;
                for user in room::members(room).collect::<Vec<_>>() {
                    let _ = room::set_ready(room, user, false);
                }
            });
        }
    }

    /// Whether another match may start: `limit` matches, and four fifths of the cores.
    pub fn has_capacity(&self, limit: usize) -> bool {
        let cores = std::thread::available_parallelism().map_or(1, usize::from) as u32;
        let state = self.lock();
        let promised = promised(
            state
                .matches
                .values()
                .map(|live| (live.handle.load(), live.setup.info.players.len())),
        );
        state.matches.len() < limit && promised < cores * 800
    }

    /// Rooms that survived a restart. Their people have yet to return.
    pub fn restore_rooms(&self, rooms: Vec<Room>) -> Vec<Uuid> {
        let mut state = self.lock();
        let mut absent = Vec::new();
        for mut room in rooms {
            room.playing = room.playing.filter(|id| state.matches.contains_key(id));
            for user in room::members(&room).collect::<Vec<_>>() {
                room::set_connected(&mut room, user, false);
                state.room_of.insert(user, room.code.clone());
                absent.push(user);
            }
            state.rooms.insert(room.code.clone(), room);
        }
        absent
    }

    /// Stops matches after saving them and tells everyone to come back.
    pub fn shut_down(&self) {
        let mut state = self.lock();
        state.closing = true;
        // Rooms stay in Redis for the next start, so the closing connections must not empty them.
        state.changes = None;
        state.matches.values().for_each(|live| live.handle.send(Input::Shutdown));
        for person in state.people.values() {
            person.out.json(&ServerMessage::Restarting);
            person.out.close(CLOSE_RESTART);
        }
    }
}

fn not_here() -> Failure {
    Failure::new(ErrorCode::NotSignedIn, "not connected")
}

impl State {
    fn tell(&self, user: Uuid, message: &ServerMessage) {
        if let Some(person) = self.people.get(&user) {
            person.out.json(message);
        }
    }

    /// What one person says to another, who may have blocked them.
    fn pass_on(&self, from: Uuid, to: Uuid, message: &ServerMessage) {
        if let Some(person) = self.people.get(&to).filter(|person| !person.circle.blocked.contains(&from)) {
            person.out.json(message);
        }
    }

    fn room(&self, user: Uuid) -> Result<&Room> {
        let code = self.room_of.get(&user).ok_or_else(|| Failure::not_found("room"))?;
        self.rooms.get(code).ok_or_else(|| Failure::not_found("room"))
    }

    fn fighting(&self, user: Uuid) -> Result<(Place, &Live)> {
        let live = self.match_of.get(&user).and_then(|id| self.matches.get(id));
        live.and_then(|live| Some((live.place(user)?, live)))
            .ok_or_else(|| Failure::not_found("match"))
    }

    /// Ends a player's part in a match, unless they already fight elsewhere.
    fn release(&mut self, user: Uuid, id: Uuid) {
        if self.match_of.get(&user) == Some(&id) {
            self.match_of.remove(&user);
        }
        self.refresh_presence(user);
    }

    fn tell_settled(&mut self, setup: &Setup, settlements: Vec<Settlement>) {
        let (id, duel) = (setup.info.id, setup.info.mode == Mode::OneVsOne);
        for Settlement { user, result, reward } in settlements {
            if let (Some(person), Some(change), true) = (self.people.get_mut(&user), result.rating, duel) {
                person.rating = change.after;
            }
            self.tell(user, &ServerMessage::Settled { id, result, reward });
        }
    }

    /// Not in a match and not waiting for one.
    fn require_free(&mut self, user: Uuid) -> Result<()> {
        if self.match_of.contains_key(&user) {
            return Err(Failure::new(ErrorCode::AlreadyPlaying, "finish or resign your match first"));
        }
        if self.queue.leave(user) {
            self.tell(user, &ServerMessage::QueueLeft);
        }
        Ok(())
    }

    /// Changes a room, or leaves it as it was when the change is refused.
    fn try_room(&mut self, user: Uuid, change: impl FnOnce(&mut Room) -> Result<()>) -> Result<()> {
        let code = self.room(user)?.code.clone();
        let room = self.rooms.get_mut(&code).expect("found above");
        if room.playing.is_some() {
            return Err(Failure::new(ErrorCode::AlreadyPlaying, "the match is running"));
        }
        change(room)?;
        self.change_room(&code, |_| {});
        Ok(())
    }

    /// Changes a room and tells its members and Redis.
    fn change_room(&mut self, code: &str, change: impl FnOnce(&mut Room)) {
        let Some(room) = self.rooms.get_mut(code) else { return };
        change(room);
        let room = room.clone();
        let members: Vec<Uuid> = room::members(&room).collect();
        let message = ServerMessage::Room { room: room.clone() };
        for member in members {
            self.tell(member, &message);
            self.refresh_presence(member);
        }
        self.store(Ok(room));
    }

    fn store(&self, change: RoomChange) {
        if let Some(changes) = &self.changes {
            let _ = changes.send(change);
        }
    }

    fn leave_room(&mut self, user: Uuid, reason: LeftReason) {
        let Some(code) = self.room_of.remove(&user) else { return };
        self.tell(user, &ServerMessage::RoomLeft { reason });
        self.refresh_presence(user);
        let Some(room) = self.rooms.get_mut(&code) else { return };
        if room::leave(room, user) {
            return self.change_room(&code, |_| {});
        }
        let room = self.rooms.remove(&code).expect("found above");
        for person in room.spectators {
            self.room_of.remove(&person.id);
            self.tell(
                person.id,
                &ServerMessage::RoomLeft {
                    reason: LeftReason::Closed,
                },
            );
            self.refresh_presence(person.id);
        }
        self.store(Err(code));
    }

    fn join_match(&mut self, user: Uuid, id: Uuid) -> Result<()> {
        let missing = || Failure::not_found("match");
        let live = self.matches.get(&id).ok_or_else(missing)?;
        let place = live.place(user);
        if place.is_none() {
            let setup = &live.setup;
            let invited = setup.public
                || setup.guests.contains(&user)
                || setup.room.as_ref().is_some_and(|r| self.room_of.get(&user) == Some(r));
            if !setup.info.spectators || !invited {
                return Err(missing());
            }
            self.require_free(user)?;
        }
        self.detach(user);
        let (Some(live), Some(person)) = (self.matches.get_mut(&id), self.people.get_mut(&user)) else {
            return Err(missing());
        };
        person.attached = Some(id);
        live.away.remove(&user);
        live.handle.send(Input::Attach {
            conn: person.conn,
            place,
            out: person.out.clone(),
        });
        Ok(())
    }

    fn detach(&mut self, user: Uuid) {
        let Some(person) = self.people.get_mut(&user) else { return };
        if let Some(live) = person.attached.take().and_then(|id| self.matches.get_mut(&id)) {
            live.away.insert(user, Instant::now());
            live.handle.send(Input::Detach { conn: person.conn });
        }
    }

    /// Removes a connection. `why` is told to it first.
    fn drop_connection(&mut self, user: Uuid, why: Option<ErrorCode>) {
        self.detach(user);
        self.queue.leave(user);
        let Some(person) = self.people.remove(&user) else { return };
        if let Some(code) = why {
            person.out.error(None, code, "this connection was ended by the server");
            person.out.close(CLOSE_REFUSED);
        }
        self.tell_friends(&person.circle, user, Presence::Offline);
        if let Some(code) = self.room_of.get(&user).cloned() {
            self.change_room(&code, |room| room::set_connected(room, user, false));
        }
    }

    fn tell_friends(&self, circle: &Circle, user: Uuid, presence: Presence) {
        for friend in &circle.friends {
            self.tell(*friend, &ServerMessage::Presence { user, presence });
        }
    }

    fn refresh_presence(&mut self, user: Uuid) {
        let presence = if self.match_of.contains_key(&user) {
            Presence::InMatch
        } else if self.room_of.contains_key(&user) {
            Presence::InRoom
        } else {
            Presence::Online
        };
        let Some(person) = self.people.get_mut(&user).filter(|person| person.presence != presence) else {
            return;
        };
        person.presence = presence;
        let circle = person.circle.clone();
        self.tell_friends(&circle, user, presence);
    }

    fn report_queue(&self, now: Instant) {
        for entry in self.queue.iter() {
            let (players, needed) = self.queue.outlook(entry, now);
            let message = ServerMessage::Queue {
                mode: entry.mode,
                ranked: entry.ranked,
                waiting: now.duration_since(entry.since).as_secs() as u32,
                players: players as u32,
                needed: needed as u32,
            };
            self.tell(entry.person.id, &message);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_young_match_counts_as_what_it_will_grow_to() {
        assert_eq!(promised([(20, 10), (150, 10), (1, 2)].into_iter()), 110 + 150 + 22);
    }
}
