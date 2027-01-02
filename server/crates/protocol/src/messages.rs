//! JSON messages on the same WebSocket as the binary match frames. The TypeScript types are generated from these.
use crate::generated::office;
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

pub const MAX_CHAT_CHARS: usize = 200;
/// Team and color numbers are below this.
pub const MAX_SLOTS: usize = crate::generated::MAX_PLAYERS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub enum Mode {
    #[serde(rename = "1v1")]
    OneVsOne,
    #[serde(rename = "2v2")]
    TwoVsTwo,
    #[serde(rename = "3v3")]
    ThreeVsThree,
    #[serde(rename = "4v4")]
    FourVsFour,
    #[serde(rename = "ffa")]
    FreeForAll,
    #[serde(rename = "custom")]
    Custom,
}

impl Mode {
    /// Modes with a matchmaking queue.
    pub const QUEUED: [Self; 5] = [
        Self::OneVsOne,
        Self::TwoVsTwo,
        Self::ThreeVsThree,
        Self::FourVsFour,
        Self::FreeForAll,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::OneVsOne => "1v1",
            Self::TwoVsTwo => "2v2",
            Self::ThreeVsThree => "3v3",
            Self::FourVsFour => "4v4",
            Self::FreeForAll => "ffa",
            Self::Custom => "custom",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::QUEUED
            .into_iter()
            .chain([Self::Custom])
            .find(|mode| mode.name() == name)
    }

    /// Players in a full queued match, 0 for custom rooms.
    pub fn players(self) -> usize {
        match self {
            Self::OneVsOne => 2,
            Self::TwoVsTwo => 4,
            Self::ThreeVsThree => 6,
            Self::FourVsFour => 8,
            Self::FreeForAll => MAX_SLOTS,
            Self::Custom => 0,
        }
    }
}

/// What kind of game a room is for. It deals the teams, which the host may then change.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Style {
    Duel,
    Teams,
    FreeForAll,
    /// Everyone together against the computer.
    Cooperative,
    /// One player against a castle that somebody built. Never the style of a room.
    Siege,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct RoomSettings {
    pub name: String,
    pub style: Style,
    /// Listed for everyone. Private rooms are joined by code.
    pub public: bool,
    /// A `MapKind`.
    pub map: u8,
    /// Tiles along each side.
    pub size: u16,
    /// Empty for a random map.
    pub seed: Option<u32>,
    /// Starting goods, 100 is normal.
    pub start_scale: u16,
    pub no_fog: bool,
    /// Every few days the weakest realm falls, and nobody makes peace.
    pub reckoning: bool,
    /// Most of the free villages and towers, held for some days, win.
    pub land: bool,
    /// So does enough gold.
    pub riches: bool,
    /// The bits of the rules that a match may have or not, see `generated::mode`.
    pub mechanics: i32,
    pub spectators: bool,
}

/// What a player has earned and shows to others.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Look {
    /// Index of a banner.
    pub banner: i16,
    /// Empty for none.
    pub title: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Occupant {
    Open,
    Closed,
    Human {
        user: Uuid,
        name: String,
        look: Look,
        ready: bool,
        connected: bool,
        /// In ranked duels.
        rating: i32,
        /// Milliseconds to the server and back.
        latency: u16,
    },
    Computer {
        personality: u8,
        difficulty: u8,
    },
}

impl Occupant {
    /// Who sits here, if it is a person.
    pub fn user(&self) -> Option<Uuid> {
        match self {
            Self::Human { user, .. } => Some(*user),
            _ => None,
        }
    }

    fn closed() -> Self {
        Self::Closed
    }
}

/// What one of two people who share a castle decides. The other one has the other office.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Office {
    /// Food, gold, trade and everything that is built for them.
    Vizier,
    /// Soldiers, walls and sieges.
    #[default]
    General,
}

impl Office {
    pub fn other(self) -> Self {
        match self {
            Self::Vizier => Self::General,
            Self::General => Self::Vizier,
        }
    }

    /// As the simulation counts them.
    pub fn number(self) -> u32 {
        (match self {
            Self::Vizier => office::VIZIER,
            Self::General => office::GENERAL,
        }) as u32
    }
}

/// What one ruler of a shared castle tells the other with one click. Each reads it in their own language.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Call {
    Look,
    Defend,
    Attack,
    Soldiers,
    Gold,
    Weapons,
    People,
    Yes,
    No,
}

/// A place in the world, in simulation units.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Spot {
    pub x: u32,
    pub y: u32,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Slot {
    pub occupant: Occupant,
    /// Rules the castle together with the person in `occupant`. Closed unless the castle is shared, and never a computer.
    #[serde(default = "Occupant::closed")]
    pub partner: Occupant,
    /// Of the person in `occupant`. Means nothing unless the castle is shared.
    #[serde(default)]
    pub office: Office,
    pub team: u8,
    pub color: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Person {
    pub id: Uuid,
    pub name: String,
    pub look: Look,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Room {
    pub code: String,
    pub host: Uuid,
    pub settings: RoomSettings,
    pub slots: Vec<Slot>,
    pub spectators: Vec<Person>,
    /// The match this room started, while it runs.
    pub playing: Option<Uuid>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct MatchPlayer {
    /// The player's number in the simulation.
    pub slot: u8,
    /// Empty for computer lords.
    pub user: Option<Uuid>,
    pub name: String,
    pub look: Look,
    /// Rules the same castle as `user`, with the other office.
    #[serde(default)]
    pub partner: Option<Person>,
    /// Of `user`. Means nothing without a partner.
    #[serde(default)]
    pub office: Office,
    pub team: u8,
    pub color: u8,
    pub personality: u8,
    pub difficulty: u8,
}

impl MatchPlayer {
    /// Everyone who rules this realm, the one it belongs to first.
    pub fn people(&self) -> impl Iterator<Item = Uuid> + '_ {
        self.user.into_iter().chain(self.partner.iter().map(|partner| partner.id))
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct MatchInfo {
    pub id: Uuid,
    pub mode: Mode,
    pub style: Style,
    pub ranked: bool,
    pub map: u8,
    pub size: u16,
    /// Your player number. Empty when watching.
    pub you: Option<u8>,
    pub players: Vec<MatchPlayer>,
    pub spectators: bool,
    /// The castle under attack, in a siege.
    #[serde(default)]
    pub castle: Option<Besieged>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Besieged {
    pub code: String,
    pub name: String,
    /// Who built it. Empty for the castle of a lord.
    pub owner: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Outcome {
    Victory,
    Defeat,
    Draw,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum EndReason {
    /// One team is left.
    Conquest,
    TimeLimit,
    /// Every human left.
    Abandoned,
    /// The simulation failed. Nothing is rated.
    Failed,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct PlayerResult {
    pub slot: u8,
    /// 1 for the winners. 0 if the match ended before the place was decided.
    pub place: u8,
    pub outcome: Outcome,
    pub score: i32,
    pub kills: i32,
    pub losses: i32,
    pub buildings_lost: i32,
    /// Realms brought down.
    pub conquests: i32,
    /// Only in ranked matches.
    pub rating: Option<RatingChange>,
}

/// What a match adds to a player's own progress.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Reward {
    /// For the match alone, without missions.
    pub experience: i32,
    /// All experience before and after.
    pub before: i32,
    pub after: i32,
    /// Rated matches in this mode and season, with this one. 0 after an unranked match.
    pub ranked_games: i32,
    /// Weekly missions that moved.
    pub missions: Vec<MissionProgress>,
    /// Every mission of the week is done, with this match.
    pub full_week: bool,
    /// What the player may use from now on.
    pub banners: Vec<i16>,
    pub titles: Vec<String>,
    pub achievements: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct MissionProgress {
    pub mission: String,
    /// Stops at the goal.
    pub progress: i32,
    pub done: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct RatingChange {
    pub before: i32,
    pub after: i32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct MatchResult {
    pub reason: EndReason,
    pub winner_team: Option<u8>,
    pub ticks: u32,
    pub players: Vec<PlayerResult>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct MatchState {
    /// Before the first tick, while players load.
    pub loading: bool,
    pub paused: bool,
    /// Players who voted to change `paused`.
    pub votes: Vec<u8>,
    pub votes_needed: u8,
    /// Players who have no connection, with the seconds until they forfeit.
    pub missing: Vec<Missing>,
    /// People who share a castle and are not there. The other one holds both offices until they return.
    pub away: Vec<Uuid>,
    /// Those of them who have left the castle to the other one for good.
    pub left: Vec<Uuid>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export_to = "messages.ts")]
pub struct Missing {
    pub slot: u8,
    pub seconds: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Channel {
    /// Everyone who is neither in a room nor in a match.
    Lobby,
    Room,
    Team,
    Match,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum Presence {
    Offline,
    Online,
    InRoom,
    InMatch,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[ts(export_to = "messages.ts")]
pub enum ClientMessage {
    /// Must be the first message. Any other message may carry a number `request` beside its fields, which `done` or
    /// `error` repeats.
    Hello {
        protocol: u32,
        abi: u32,
        token: String,
    },
    CreateRoom {
        settings: RoomSettings,
        players: u8,
    },
    JoinRoom {
        code: String,
        spectate: bool,
    },
    LeaveRoom,
    UpdateRoom {
        settings: RoomSettings,
    },
    /// Host only: opens or closes a slot or seats a computer lord.
    SetSlot {
        slot: u8,
        occupant: Occupant,
    },
    /// Moves to an open slot or to the open second place of a castle, also from the spectators.
    TakeSlot {
        slot: u8,
    },
    /// Your own slot, or a computer's slot if you are the host.
    SetBanner {
        slot: u8,
        team: u8,
        color: u8,
    },
    /// Opens or closes the second place in your own castle.
    ShareCastle {
        shared: bool,
    },
    /// Takes an office in the castle you share. Your partner gets the other one.
    SetOffice {
        office: Office,
    },
    Ready {
        ready: bool,
    },
    Kick {
        user: Uuid,
    },
    Start,
    Invite {
        user: Uuid,
    },
    Chat {
        channel: Channel,
        text: String,
    },
    /// To whoever rules your castle with you.
    Call {
        call: Call,
        spot: Option<Spot>,
    },
    JoinQueue {
        mode: Mode,
        ranked: bool,
    },
    LeaveQueue,
    /// Attacks a castle. The camp is on a `side` of the land: 0 is north, then with the clock. `troops` are pairs of kind and
    /// number, drawn up one behind the other.
    Besiege {
        castle: String,
        side: u8,
        troops: Vec<(u8, u16)>,
    },
    /// Starts or resumes the views of your match, or of a match you watch.
    JoinMatch {
        id: Uuid,
    },
    /// Whoever shares a castle leaves it to the partner. Anybody else surrenders.
    Resign,
    /// Stop receiving views. A player who leaves must return in time or forfeits.
    LeaveMatch,
    VotePause {
        pause: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum ServerMessage {
    Welcome {
        user: Person,
        /// What you were part of before the connection was lost.
        room: Option<Room>,
        #[serde(rename = "match")]
        current: Option<MatchInfo>,
        /// Seconds that a player without a connection keeps the place in a match. Less if `match` is already waiting.
        return_within: u32,
    },
    /// A message that carried a `request` number was accepted.
    Done {
        request: u32,
    },
    Error {
        /// The `request` number of the message that was refused, if it had one.
        request: Option<u32>,
        code: ErrorCode,
        /// For developers. Players see a text chosen by `code`.
        message: String,
    },
    Room {
        room: Room,
    },
    RoomLeft {
        reason: LeftReason,
    },
    Invitation {
        from: Person,
        code: String,
        room: String,
    },
    Chat {
        channel: Channel,
        from: Person,
        text: String,
    },
    /// From whoever rules your castle with you.
    Call {
        call: Call,
        spot: Option<Spot>,
    },
    Presence {
        user: Uuid,
        presence: Presence,
    },
    /// The friends list changed: fetch it again.
    FriendsChanged,
    Queue {
        mode: Mode,
        ranked: bool,
        waiting: u32,
        /// People in this queue, you included.
        players: u32,
        /// People it takes to start. Goes down while somebody waits for a free-for-all.
        needed: u32,
    },
    QueueLeft,
    MatchFound {
        #[serde(rename = "match")]
        info: MatchInfo,
    },
    /// Numbers of views, and sequence numbers of commands, start again after this.
    MatchJoined {
        #[serde(rename = "match")]
        info: MatchInfo,
        /// Seconds by which the views are late. Only spectators wait.
        delay: u32,
    },
    MatchState {
        state: MatchState,
    },
    MatchEnded {
        id: Uuid,
        result: MatchResult,
    },
    /// Your part in a match is decided, which may be long before the match ends. You are free to start another.
    Settled {
        id: Uuid,
        result: PlayerResult,
        reward: Reward,
    },
    /// The server restarts. Running matches continue after reconnecting.
    Restarting,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum LeftReason {
    Left,
    Kicked,
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum ErrorCode {
    InvalidRequest,
    InvalidCredentials,
    NotSignedIn,
    SessionExpired,
    /// The browser runs an older or newer game than the server. Reload.
    VersionMismatch,
    Banned,
    Muted,
    Forbidden,
    NotFound,
    NameTaken,
    EmailTaken,
    WeakPassword,
    TooManyRequests,
    TooLarge,
    Damaged,
    LimitReached,
    RoomFull,
    AlreadyPlaying,
    NotReady,
    ServerFull,
    Unavailable,
    /// Signed in from another place.
    Replaced,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_fields_and_types_are_refused() {
        let parse = serde_json::from_str::<ClientMessage>;
        assert_eq!(
            parse(r#"{"type":"ready","ready":true}"#).unwrap(),
            ClientMessage::Ready { ready: true }
        );
        assert!(parse(r#"{"type":"ready","ready":true,"user":"x"}"#).is_err());
        assert!(parse(r#"{"type":"become_admin"}"#).is_err());
    }

    #[test]
    fn writes_the_typescript_types() {
        let config = ts_rs::Config::from_env();
        ClientMessage::export_all(&config).unwrap();
        ServerMessage::export_all(&config).unwrap();
        crate::api::export(&config);
    }
}
