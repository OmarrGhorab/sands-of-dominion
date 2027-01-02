//! The rules of one room, without connections or storage.
use crate::error::{ErrorCode, Failure, Result};
use protocol::{
    generated::{controller, map_kind, mode},
    messages::{MAX_SLOTS, MatchInfo, MatchPlayer, Mode, Occupant, Office, Person, Room, RoomSettings, Slot, Style},
};
use uuid::Uuid;

use crate::game::Setup;

/// No letters or digits that are easily confused when read aloud.
const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_SPECTATORS: usize = 16;
/// Limits for the numbers the simulation will judge in detail.
const MAX_KIND: u8 = 31;

pub fn random_code() -> String {
    (0..6)
        .map(|_| CODE_ALPHABET[rand::random_range(0..CODE_ALPHABET.len())] as char)
        .collect()
}

fn check_settings(settings: &mut RoomSettings) -> Result<()> {
    settings.name = settings.name.trim().to_owned();
    let named = (1..=40).contains(&settings.name.chars().count()) && !settings.name.chars().any(char::is_control);
    // The showcase settlement is a demonstration for one player.
    let map = i32::from(settings.map) < map_kind::SHOWCASE;
    let size = (64..=512).contains(&settings.size) && settings.size.is_multiple_of(16);
    let known = settings.mechanics & !mode::MECHANICS == 0;
    if named && map && size && known && settings.style != Style::Siege && (10..=1000).contains(&settings.start_scale) {
        Ok(())
    } else {
        Err(Failure::invalid("the room settings are not valid"))
    }
}

pub fn open(host: Player, mut settings: RoomSettings, players: u8, code: String) -> Result<Room> {
    check_settings(&mut settings)?;
    if !(2..=MAX_SLOTS as u8).contains(&players) {
        return Err(Failure::invalid(format!("a room has 2 to {MAX_SLOTS} players")));
    }
    let slot = |i: u8| Slot {
        occupant: if i < players { Occupant::Open } else { Occupant::Closed },
        partner: Occupant::Closed,
        office: Office::default(),
        team: deal_team(settings.style, i, false),
        color: i,
    };
    let slots = (0..MAX_SLOTS as u8).map(slot).collect();
    let mut room = Room {
        code,
        host: host.person.id,
        settings,
        slots,
        spectators: Vec::new(),
        playing: None,
    };
    join(&mut room, host, false)?;
    Ok(room)
}

/// Someone who takes a seat.
#[derive(Clone, Debug)]
pub struct Player {
    pub person: Person,
    pub rating: i32,
    pub latency: u16,
}

fn seat(player: Player) -> Occupant {
    Occupant::Human {
        user: player.person.id,
        name: player.person.name,
        look: player.person.look,
        ready: false,
        connected: true,
        rating: player.rating,
        latency: player.latency,
    }
}

fn deal_team(style: Style, index: u8, computer: bool) -> u8 {
    match style {
        Style::Duel | Style::Teams | Style::Siege => index % 2,
        Style::FreeForAll => index,
        Style::Cooperative => computer.into(),
    }
}

fn is_user(slot: &Slot, id: Uuid) -> bool {
    [&slot.occupant, &slot.partner].iter().any(|seat| seat.user() == Some(id))
}

/// Where this person sits.
fn seat_of(room: &mut Room, id: Uuid) -> Option<&mut Occupant> {
    let seats = room.slots.iter_mut().flat_map(|slot| [&mut slot.occupant, &mut slot.partner]);
    seats.into_iter().find(|seat| seat.user() == Some(id))
}

fn taken(seat: &Occupant) -> bool {
    matches!(seat, Occupant::Human { .. } | Occupant::Computer { .. })
}

pub fn members(room: &Room) -> impl Iterator<Item = Uuid> + '_ {
    let players = room.slots.iter().flat_map(|slot| [&slot.occupant, &slot.partner]);
    players
        .filter_map(Occupant::user)
        .chain(room.spectators.iter().map(|person| person.id))
}

/// How many places are taken, and how many there are. A shared castle has two.
pub fn places(room: &Room) -> (usize, usize) {
    let seats = || room.slots.iter().flat_map(|slot| [&slot.occupant, &slot.partner]);
    (
        seats().filter(|seat| taken(seat)).count(),
        seats().filter(|seat| **seat != Occupant::Closed).count(),
    )
}

/// Frees a place. Whoever stays in a shared castle keeps it, with the office they had.
fn vacate(slot: &mut Slot, user: Uuid) {
    if slot.partner.user() == Some(user) {
        slot.partner = Occupant::Open;
    } else if slot.occupant.user() == Some(user) {
        slot.occupant = std::mem::replace(&mut slot.partner, Occupant::Closed);
        if slot.occupant.user().is_some() {
            slot.partner = Occupant::Open;
            slot.office = slot.office.other();
        } else {
            slot.occupant = Occupant::Open;
        }
    }
}

pub fn join(room: &mut Room, player: Player, spectate: bool) -> Result<()> {
    if spectate {
        if !room.settings.spectators || room.spectators.len() >= MAX_SPECTATORS {
            return Err(Failure::new(ErrorCode::RoomFull, "no room for spectators"));
        }
        room.spectators.push(player.person);
        return Ok(());
    }
    // A castle of one's own first, and only then a place in somebody else's.
    let castle = room.slots.iter().position(|slot| slot.occupant == Occupant::Open);
    let free = match castle {
        Some(at) => Some(&mut room.slots[at].occupant),
        None => room
            .slots
            .iter_mut()
            .map(|slot| &mut slot.partner)
            .find(|seat| **seat == Occupant::Open),
    };
    *free.ok_or_else(|| Failure::new(ErrorCode::RoomFull, "the room is full"))? = seat(player);
    Ok(())
}

/// Returns false when nobody is left to play and the room should close.
pub fn leave(room: &mut Room, user: Uuid) -> bool {
    room.slots.iter_mut().for_each(|slot| vacate(slot, user));
    room.spectators.retain(|person| person.id != user);
    let next = room.slots.iter().find_map(|slot| slot.occupant.user());
    if room.host == user
        && let Some(next) = next
    {
        room.host = next;
    }
    next.is_some()
}

fn require_host(room: &Room, user: Uuid) -> Result<()> {
    if room.host == user {
        Ok(())
    } else {
        Err(Failure::new(ErrorCode::Forbidden, "only the host may do this"))
    }
}

/// Whoever agreed to the old settings has to agree again.
fn unready(room: &mut Room) {
    for slot in &mut room.slots {
        for seat in [&mut slot.occupant, &mut slot.partner] {
            if let Occupant::Human { ready, .. } = seat {
                *ready = false;
            }
        }
    }
}

pub fn update(room: &mut Room, user: Uuid, mut settings: RoomSettings) -> Result<()> {
    require_host(room, user)?;
    check_settings(&mut settings)?;
    if !settings.spectators && !room.spectators.is_empty() {
        return Err(Failure::invalid("spectators are in the room"));
    }
    if settings.style != room.settings.style {
        for (i, slot) in (0..).zip(&mut room.slots) {
            slot.team = deal_team(settings.style, i, matches!(slot.occupant, Occupant::Computer { .. }));
        }
    }
    room.settings = settings;
    unready(room);
    Ok(())
}

fn slot_at(room: &mut Room, index: u8) -> Result<&mut Slot> {
    room.slots
        .get_mut(usize::from(index))
        .ok_or_else(|| Failure::invalid("no such slot"))
}

pub fn set_slot(room: &mut Room, user: Uuid, index: u8, occupant: Occupant) -> Result<()> {
    require_host(room, user)?;
    match occupant {
        Occupant::Human { .. } => return Err(Failure::invalid("people take their own slots")),
        Occupant::Computer { personality, difficulty } if personality.max(difficulty) > MAX_KIND => {
            return Err(Failure::invalid("no such computer lord"));
        }
        _ => {}
    }
    let style = room.settings.style;
    let slot = slot_at(room, index)?;
    if matches!(slot.occupant, Occupant::Human { .. }) {
        return Err(Failure::invalid("someone sits there"));
    }
    slot.occupant = occupant;
    if style == Style::Cooperative {
        slot.team = deal_team(style, index, matches!(slot.occupant, Occupant::Computer { .. }));
    }
    unready(room);
    Ok(())
}

pub fn take_slot(room: &mut Room, player: Player, index: u8) -> Result<()> {
    let user = player.person.id;
    let slot = slot_at(room, index)?;
    let shared = slot.partner == Occupant::Open && !is_user(slot, user);
    if slot.occupant != Occupant::Open && !shared {
        return Err(Failure::new(ErrorCode::RoomFull, "the slot is not open"));
    }
    room.slots.iter_mut().for_each(|slot| vacate(slot, user));
    room.spectators.retain(|other| other.id != user);
    let slot = slot_at(room, index)?;
    *(if shared { &mut slot.partner } else { &mut slot.occupant }) = seat(player);
    Ok(())
}

/// Opens or closes the second place in the castle that belongs to `user`.
pub fn share_castle(room: &mut Room, user: Uuid, shared: bool) -> Result<()> {
    let own = room.slots.iter_mut().find(|slot| slot.occupant.user() == Some(user));
    let slot = own.ok_or_else(|| Failure::new(ErrorCode::Forbidden, "only whoever has a castle can share it"))?;
    if slot.partner.user().is_some() {
        return Err(Failure::invalid("someone sits there"));
    }
    slot.partner = if shared { Occupant::Open } else { Occupant::Closed };
    Ok(())
}

pub fn set_office(room: &mut Room, user: Uuid, office: Office) -> Result<()> {
    let shared = |slot: &&mut Slot| is_user(slot, user) && slot.partner != Occupant::Closed;
    let slot = room.slots.iter_mut().find(shared);
    let slot = slot.ok_or_else(|| Failure::invalid("the castle is not shared"))?;
    let owner = slot.occupant.user() == Some(user);
    let next = if owner { office } else { office.other() };
    if slot.office == next {
        return Ok(());
    }
    slot.office = next;
    // Whoever gets the other office has to agree to it.
    if let Occupant::Human { ready, .. } = if owner { &mut slot.partner } else { &mut slot.occupant } {
        *ready = false;
    }
    Ok(())
}

pub fn set_banner(room: &mut Room, user: Uuid, index: u8, team: u8, color: u8) -> Result<()> {
    if usize::from(team.max(color)) >= MAX_SLOTS {
        return Err(Failure::invalid("no such team or color"));
    }
    let host = room.host == user;
    let slot = slot_at(room, index)?;
    if !is_user(slot, user) && !(host && !matches!(slot.occupant, Occupant::Human { .. })) {
        return Err(Failure::new(ErrorCode::Forbidden, "this is someone else's slot"));
    }
    let old = slot.color;
    (slot.team, slot.color) = (team, color);
    // Colors stay unique: an empty slot gives its color away, a taken one keeps it.
    let index = usize::from(index);
    if let Some(other) = (0..room.slots.len()).find(|i| *i != index && room.slots[*i].color == color) {
        if taken(&room.slots[other].occupant) {
            room.slots[index].color = old;
            return Err(Failure::invalid("this color is taken"));
        }
        room.slots[other].color = old;
    }
    Ok(())
}

pub fn set_ready(room: &mut Room, user: Uuid, value: bool) -> Result<()> {
    if let Some(Occupant::Human { ready, .. }) = seat_of(room, user) {
        *ready = value;
        return Ok(());
    }
    Err(Failure::invalid("spectators are always ready"))
}

pub fn set_latency(room: &mut Room, user: Uuid, value: u16) {
    if let Some(Occupant::Human { latency, .. }) = seat_of(room, user) {
        *latency = value;
    }
}

pub fn set_connected(room: &mut Room, user: Uuid, value: bool) {
    if let Some(Occupant::Human { connected, ready, .. }) = seat_of(room, user) {
        *connected = value;
        *ready &= value;
    }
}

/// Words for `sod_world_new`.
fn world_config(settings: &RoomSettings, players: &[MatchPlayer]) -> Vec<i32> {
    let seed = settings.seed.unwrap_or_else(rand::random);
    let (size, map, scale) = (settings.size.into(), settings.map.into(), settings.start_scale.into());
    let mut config = vec![
        size,
        seed as i32,
        0,
        map,
        players.len() as i32,
        scale,
        settings.no_fog.into(),
        [
            (settings.reckoning, mode::RECKONING),
            (settings.land, mode::LAND),
            (settings.riches, mode::RICHES),
        ]
        .into_iter()
        .filter(|(on, _)| *on)
        .fold(settings.mechanics, |word, (_, bit)| word | bit),
    ];
    for player in players {
        let control = if player.user.is_some() {
            controller::HUMAN
        } else {
            controller::COMPUTER
        };
        config.extend([
            control,
            player.team.into(),
            player.personality.into(),
            player.difficulty.into(),
        ]);
    }
    if settings.mechanics & mode::GRUDGES != 0 {
        // One word for each player: what that ruler remembers. In a room they all meet for the first time.
        config.resize(config.len() + players.len(), 0);
    }
    config
}

fn person_in(seat: &Occupant) -> Option<Person> {
    match seat {
        Occupant::Human { user, name, look, .. } => Some(Person {
            id: *user,
            name: name.clone(),
            look: look.clone(),
        }),
        _ => None,
    }
}

pub fn start(room: &Room, user: Uuid) -> Result<Setup> {
    require_host(room, user)?;
    let not_ready = |why| Err(Failure::new(ErrorCode::NotReady, why));
    if room.playing.is_some() {
        return not_ready("the last match is still running");
    }
    let seats = room.slots.iter().flat_map(|slot| [&slot.occupant, &slot.partner]);
    for seat in seats {
        if let Occupant::Human {
            user, ready, connected, ..
        } = seat
            && (!connected || !(*ready || *user == room.host))
        {
            return not_ready("not everyone is ready");
        }
    }
    // Whoever opens a castle for two has somebody in mind.
    if room.slots.iter().any(|slot| slot.partner == Occupant::Open) {
        return not_ready("a shared castle waits for its second ruler");
    }
    let mut players: Vec<MatchPlayer> = Vec::new();
    for slot in &room.slots {
        let (person, personality, difficulty) = match &slot.occupant {
            Occupant::Computer { personality, difficulty } => (None, *personality, *difficulty),
            Occupant::Human { .. } => (person_in(&slot.occupant), 0, 0),
            _ => continue,
        };
        let user = person.as_ref().map(|person| person.id);
        let (name, look) = person.map(|person| (person.name, person.look)).unwrap_or_default();
        players.push(MatchPlayer {
            slot: players.len() as u8,
            user,
            name,
            look,
            partner: person_in(&slot.partner),
            office: slot.office,
            team: slot.team,
            color: slot.color,
            personality,
            difficulty,
        });
    }
    if !players.iter().any(|player| player.team != players[0].team) {
        return not_ready("a match needs two teams");
    }
    Ok(Setup {
        config: world_config(&room.settings, &players),
        info: MatchInfo {
            id: Uuid::now_v7(),
            mode: Mode::Custom,
            style: room.settings.style,
            ranked: false,
            map: room.settings.map,
            size: room.settings.size,
            you: None,
            players,
            spectators: room.settings.spectators,
            castle: None,
        },
        opening: Vec::new(),
        attack: None,
        public: room.settings.public,
        guests: room.spectators.iter().map(|person| person.id).collect(),
        room: Some(room.code.clone()),
    })
}

/// A matchmade game. `people` are sorted by rating, and teams are dealt like cards: best with worst.
pub fn matchmade(mode: Mode, ranked: bool, people: Vec<Person>) -> Setup {
    let count = people.len();
    let team = |i: usize| match mode {
        Mode::FreeForAll | Mode::Custom => i as u8,
        _ => [0, 1, 1, 0][i % 4],
    };
    let players: Vec<MatchPlayer> = people
        .into_iter()
        .enumerate()
        .map(|(i, person)| MatchPlayer {
            slot: i as u8,
            user: Some(person.id),
            name: person.name,
            look: person.look,
            partner: None,
            office: Office::default(),
            team: team(i),
            color: i as u8,
            personality: 0,
            difficulty: 0,
        })
        .collect();
    let style = match (mode, count) {
        (Mode::FreeForAll, _) => Style::FreeForAll,
        (_, 2) => Style::Duel,
        _ => Style::Teams,
    };
    let settings = RoomSettings {
        name: String::new(),
        style,
        public: true,
        map: rand::random_range(0..map_kind::SHOWCASE as u8),
        size: match count {
            ..=2 => 128,
            3..=4 => 192,
            5..=8 => 256,
            _ => 320,
        },
        seed: None,
        start_scale: 100,
        no_fog: false,
        // Without friends and with an end in sight, a place is earned and not arranged.
        reckoning: mode == Mode::FreeForAll,
        land: false,
        riches: false,
        // A rating compares matches that were played by the same rules.
        mechanics: if ranked { 0 } else { mode::MECHANICS },
        spectators: true,
    };
    Setup {
        config: world_config(&settings, &players),
        info: MatchInfo {
            id: Uuid::now_v7(),
            mode,
            style,
            ranked,
            map: settings.map,
            size: settings.size,
            you: None,
            players,
            spectators: true,
            castle: None,
        },
        opening: Vec::new(),
        attack: None,
        public: true,
        guests: Vec::new(),
        room: None,
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use protocol::messages::Look;

    pub fn person(n: u128) -> Person {
        Person {
            id: Uuid::from_u128(n),
            name: format!("Player {n}"),
            look: Look::default(),
        }
    }

    fn player(n: u128) -> Player {
        Player {
            person: person(n),
            rating: 1500,
            latency: 0,
        }
    }

    pub fn settings() -> RoomSettings {
        RoomSettings {
            name: "Oasis".into(),
            style: Style::FreeForAll,
            public: true,
            map: 0,
            size: 64,
            seed: Some(7),
            start_scale: 100,
            no_fog: false,
            reckoning: false,
            land: false,
            riches: false,
            mechanics: 0,
            spectators: true,
        }
    }

    fn room() -> Room {
        let mut room = open(player(1), settings(), 2, random_code()).unwrap();
        join(&mut room, player(2), false).unwrap();
        room
    }

    #[test]
    fn a_match_starts_when_everyone_else_is_ready() {
        let mut room = room();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        assert_eq!(start(&room, host).unwrap_err().code, ErrorCode::NotReady);
        set_ready(&mut room, guest, true).unwrap();
        assert_eq!(start(&room, guest).unwrap_err().code, ErrorCode::Forbidden);
        let setup = start(&room, host).unwrap();
        assert_eq!(setup.config, [64, 7, 0, 0, 2, 100, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0]);
        set_connected(&mut room, guest, false);
        assert!(start(&room, host).is_err());
    }

    #[test]
    fn changed_settings_need_new_consent() {
        let mut room = room();
        set_ready(&mut room, Uuid::from_u128(2), true).unwrap();
        update(&mut room, Uuid::from_u128(1), settings()).unwrap();
        assert!(start(&room, Uuid::from_u128(1)).is_err());
        assert!(update(&mut room, Uuid::from_u128(2), settings()).is_err());
        for broken in [
            RoomSettings { size: 65, ..settings() },
            RoomSettings {
                size: 1024,
                ..settings()
            },
            RoomSettings {
                map: map_kind::SHOWCASE as u8,
                ..settings()
            },
            // Not a rule that a match may have or not, but the editor.
            RoomSettings {
                mechanics: mode::EDIT,
                ..settings()
            },
            RoomSettings {
                name: " ".into(),
                ..settings()
            },
            RoomSettings {
                start_scale: 0,
                ..settings()
            },
        ] {
            assert!(update(&mut room, Uuid::from_u128(1), broken).is_err());
        }
    }

    #[test]
    fn nobody_can_seat_or_move_someone_else() {
        let mut room = room();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        assert!(set_slot(&mut room, host, 1, Occupant::Closed).is_err());
        assert!(set_slot(&mut room, host, 2, seat(player(9))).is_err());
        assert!(set_slot(&mut room, guest, 2, Occupant::Open).is_err());
        assert!(set_slot(&mut room, host, 200, Occupant::Open).is_err());
        assert!(set_banner(&mut room, host, 1, 0, 1).is_err());
        assert!(take_slot(&mut room, player(2), 0).is_err());
        set_slot(
            &mut room,
            host,
            2,
            Occupant::Computer {
                personality: 1,
                difficulty: 2,
            },
        )
        .unwrap();
        set_banner(&mut room, host, 2, 0, 5).unwrap();
        assert_eq!((room.slots[2].color, room.slots[5].color), (5, 2));
        assert!(set_banner(&mut room, guest, 1, 1, 5).is_err(), "the color is taken");
        assert_eq!(room.slots[1].color, 1);
    }

    #[test]
    fn the_room_outlives_its_host_but_not_its_last_player() {
        let mut room = room();
        join(&mut room, player(3), true).unwrap();
        assert!(join(&mut room, player(4), false).is_err());
        assert!(leave(&mut room, Uuid::from_u128(1)));
        assert_eq!(room.host, Uuid::from_u128(2));
        assert!(!leave(&mut room, Uuid::from_u128(2)));
    }

    const GENERAL: Office = Office::General;
    const VIZIER: Office = Office::Vizier;

    /// Player 1 has opened the castle to player 2, and a computer lord stands against them.
    fn shared() -> Room {
        let mut room = open(player(1), settings(), 2, random_code()).unwrap();
        let host = Uuid::from_u128(1);
        let lord = Occupant::Computer {
            personality: 0,
            difficulty: 0,
        };
        set_slot(&mut room, host, 1, lord).unwrap();
        assert!(join(&mut room, player(2), false).is_err(), "nobody has asked for a partner");
        share_castle(&mut room, host, true).unwrap();
        join(&mut room, player(2), false).unwrap();
        room
    }

    #[test]
    fn two_people_enter_one_castle() {
        let mut room = shared();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        assert_eq!(places(&room), (3, 3));
        assert!(join(&mut room, player(3), false).is_err());
        assert_eq!(start(&room, host).unwrap_err().code, ErrorCode::NotReady);
        set_ready(&mut room, guest, true).unwrap();
        let setup = start(&room, host).unwrap();
        // For the simulation there is one realm with one human ruler.
        assert_eq!(setup.config[4], 2);
        let castle = &setup.info.players[0];
        assert_eq!(castle.people().collect::<Vec<_>>(), [host, guest]);
        assert_eq!((castle.office, setup.info.players[1].people().count()), (GENERAL, 0));
    }

    #[test]
    fn partners_trade_offices_and_agree_again() {
        let mut room = shared();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        set_ready(&mut room, guest, true).unwrap();
        set_office(&mut room, host, VIZIER).unwrap();
        assert_eq!(room.slots[0].office, VIZIER);
        assert!(start(&room, host).is_err(), "the guest has not agreed to be the general");
        set_ready(&mut room, guest, true).unwrap();
        set_office(&mut room, guest, VIZIER).unwrap();
        assert_eq!(room.slots[0].office, GENERAL);
        assert!(start(&room, host).is_ok());
        assert!(set_office(&mut room, Uuid::from_u128(9), VIZIER).is_err());
    }

    #[test]
    fn whoever_stays_keeps_the_castle_and_the_office() {
        let mut room = shared();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        assert!(share_castle(&mut room, host, false).is_err(), "the partner sits there");
        assert!(share_castle(&mut room, guest, false).is_err(), "it is not the guest's castle");
        assert!(leave(&mut room, host));
        let slot = &room.slots[0];
        assert_eq!((slot.occupant.user(), &slot.partner), (Some(guest), &Occupant::Open));
        assert_eq!((slot.office, room.host), (VIZIER, guest));
        assert!(start(&room, guest).is_err(), "a place for a partner is open");
        share_castle(&mut room, guest, false).unwrap();
        assert!(start(&room, guest).is_ok());
    }

    #[test]
    fn a_partner_may_move_out_and_back() {
        let mut room = shared();
        let (host, guest) = (Uuid::from_u128(1), Uuid::from_u128(2));
        set_slot(&mut room, host, 2, Occupant::Open).unwrap();
        take_slot(&mut room, player(2), 2).unwrap();
        assert_eq!(
            (room.slots[0].partner.clone(), room.slots[2].occupant.user()),
            (Occupant::Open, Some(guest))
        );
        assert!(take_slot(&mut room, player(1), 0).is_err(), "nobody is their own partner");
        take_slot(&mut room, player(2), 0).unwrap();
        assert_eq!(
            (room.slots[0].partner.user(), &room.slots[2].occupant),
            (Some(guest), &Occupant::Open)
        );
        // The owner moves in with the former partner, and the castle stays behind with them.
        take_slot(&mut room, player(1), 2).unwrap();
        assert_eq!(
            (room.slots[0].occupant.user(), room.slots[2].occupant.user()),
            (Some(guest), Some(host))
        );
    }

    #[test]
    fn rooms_stored_before_castles_were_shared_still_open() {
        let mut room = serde_json::to_value(room()).unwrap();
        for slot in room["slots"].as_array_mut().unwrap() {
            let slot = slot.as_object_mut().unwrap();
            slot.remove("partner");
            slot.remove("office");
        }
        let room: Room = serde_json::from_value(room).unwrap();
        assert!(room.slots.iter().all(|slot| slot.partner == Occupant::Closed));
    }

    #[test]
    fn one_team_is_no_match() {
        let mut room = room();
        set_banner(&mut room, Uuid::from_u128(2), 1, 0, 1).unwrap();
        set_ready(&mut room, Uuid::from_u128(2), true).unwrap();
        assert!(start(&room, Uuid::from_u128(1)).is_err());
    }

    #[test]
    fn matchmaking_deals_even_teams() {
        let setup = matchmade(Mode::TwoVsTwo, true, (0..4).map(person).collect());
        let teams: Vec<u8> = setup.info.players.iter().map(|p| p.team).collect();
        assert_eq!(teams, [0, 1, 1, 0]);
        assert_eq!(setup.config.len(), 8 + 4 * 4);
    }

    #[test]
    fn everyone_for_themselves_means_no_friends_and_an_end() {
        let setup = |mode, count| matchmade(mode, true, (0..count).map(person).collect());
        let ten = setup(Mode::FreeForAll, 10);
        assert_eq!((ten.info.size, ten.config[4], ten.config[7]), (320, 10, mode::RECKONING));
        assert_eq!(setup(Mode::OneVsOne, 2).config[7], 0);
    }

    #[test]
    fn a_host_opens_more_ways_to_win() {
        let config = world_config(
            &RoomSettings {
                land: true,
                riches: true,
                ..settings()
            },
            &[],
        );
        assert_eq!(config[7], mode::LAND + mode::RICHES);
    }

    #[test]
    fn rulers_who_remember_know_nobody_in_a_room() {
        let unranked = matchmade(Mode::FreeForAll, false, (0..4).map(person).collect()).config;
        assert_ne!(unranked[7] & mode::GRUDGES, 0);
        assert_eq!(unranked[8 + 4 * 4..], [0; 4]);
        let ranked = matchmade(Mode::FreeForAll, true, (0..4).map(person).collect()).config;
        assert_eq!(ranked.len(), 8 + 4 * 4);
    }

    #[test]
    fn allies_face_the_computer_together() {
        let with = |style| RoomSettings { style, ..settings() };
        let teams = |room: &Room| room.slots.iter().take(3).map(|slot| slot.team).collect::<Vec<_>>();
        let mut room = open(player(1), with(Style::Cooperative), 3, random_code()).unwrap();
        join(&mut room, player(2), false).unwrap();
        let lord = Occupant::Computer {
            personality: 0,
            difficulty: 0,
        };
        set_slot(&mut room, Uuid::from_u128(1), 2, lord).unwrap();
        assert_eq!(teams(&room), [0, 0, 1]);
        update(&mut room, Uuid::from_u128(1), with(Style::Teams)).unwrap();
        assert_eq!(teams(&room), [0, 1, 0]);
    }
}
