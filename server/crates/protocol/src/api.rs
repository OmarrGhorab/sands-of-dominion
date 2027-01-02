//! Bodies of the REST endpoints under `/api`. docs/NETWORK_PROTOCOL.md lists the routes.
use crate::messages::{EndReason, ErrorCode, Look, MissionProgress, Mode, Outcome, Presence, RatingChange, Style};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;
use uuid::Uuid;

/// Milliseconds since 1970, as JavaScript counts.
pub type Millis = i64;

macro_rules! dto {
    ($($(#[$meta:meta])* $name:ident { $($(#[$field_meta:meta])* $field:ident: $type:ty),* $(,)? })*) => {
        $(
            $(#[$meta])*
            #[derive(Clone, Debug, Serialize, Deserialize, TS)]
            #[ts(export_to = "messages.ts")]
            pub struct $name { $($(#[$field_meta])* pub $field: $type),* }
        )*

        #[cfg(test)]
        pub fn export(config: &ts_rs::Config) {
            $($name::export_all(config).unwrap();)*
        }
    };
}

dto! {
    /// Body of every failed request.
    ApiError { code: ErrorCode, message: String }

    /// What this server offers.
    ServerInfo {
        protocol: u32,
        abi: u32,
        /// Whether Google sign-in is set up.
        google: bool,
        online: u32,
        matches: u32,
    }

    /// Without an email nobody can prove later that a forgotten account is theirs.
    Register { name: String, email: Option<String>, password: String }
    SignIn {
        /// Name or email.
        login: String,
        password: String,
    }
    /// A taken or missing name gets a number.
    Guest { name: Option<String> }
    ChangePassword { current: String, new: String }
    /// Confirms with the password, or with the name for accounts without one.
    DeleteAccount { confirm: String }

    /// The refresh token travels only in an HttpOnly cookie.
    Session {
        token: String,
        expires: Millis,
        profile: Profile,
    }
    SessionSummary { id: Uuid, created: Millis, last_used: Millis, current: bool }

    Profile {
        id: Uuid,
        name: String,
        guest: bool,
        /// Whether this account signs in with one. Only told in your own profile, like the email.
        password: bool,
        moderator: bool,
        email: Option<String>,
        /// Index of a portrait.
        avatar: i16,
        look: Look,
        /// Decides the level.
        experience: i32,
        created: Millis,
    }
    UpdateProfile { name: Option<String>, avatar: Option<i16>, banner: Option<i16>, title: Option<String> }

    Statistics {
        matches: i32,
        victories: i32,
        defeats: i32,
        draws: i32,
        kills: i32,
        losses: i32,
        buildings_lost: i32,
        seconds_played: i32,
    }
    /// Of the current season.
    Rating {
        mode: Mode,
        rating: i32,
        deviation: i32,
        games: i32,
        victories: i32,
        /// Place on the leaderboard, after the placement matches.
        rank: Option<i32>,
    }
    PlayerPage {
        profile: Profile,
        statistics: Statistics,
        ratings: Vec<Rating>,
        achievements: Vec<Earned>,
        /// The best rating of any season, counted from the end of its placement matches.
        peak: Option<i32>,
        /// Weeks with every mission done.
        full_weeks: i32,
    }
    /// The missions of this week.
    Week { missions: Vec<MissionProgress>, renews: Millis }
    Earned { id: String, at: Millis }
    Achievement { id: String, earned: Option<Millis> }

    Leaderboard { season: i32, ends: Millis, entries: Vec<LeaderboardEntry> }
    LeaderboardEntry {
        rank: i32,
        id: Uuid,
        name: String,
        avatar: i16,
        look: Look,
        rating: i32,
        games: i32,
        victories: i32,
    }

    Friend { id: Uuid, name: String, state: FriendState, presence: Presence }
    AddFriend { name: String }

    RoomSummary {
        code: String,
        name: String,
        host: String,
        style: Style,
        map: u8,
        size: u16,
        start_scale: u16,
        players: u8,
        slots: u8,
        spectators: bool,
        /// The match has begun. It can be watched if `spectators` is set.
        playing: bool,
    }
    LiveMatch { id: Uuid, mode: Mode, ranked: bool, map: u8, minutes: u32, players: Vec<String> }

    HistoryEntry {
        id: Uuid,
        mode: Mode,
        style: Style,
        ranked: bool,
        map: u8,
        ended: Millis,
        ticks: i32,
        reason: EndReason,
        outcome: Outcome,
        /// 0 if it was never decided.
        place: u8,
        experience: i32,
        rating: Option<RatingChange>,
        players: Vec<HistoryPlayer>,
        /// Name of the castle, in a siege.
        castle: Option<String>,
        replay: bool,
    }
    HistoryPlayer { user: Option<Uuid>, name: String, team: u8, outcome: Outcome }

    /// The save itself is uploaded and downloaded as bytes.
    CloudSave {
        slot: String,
        /// Lowercase hex SHA-256 of the bytes.
        sha256: String,
        bytes: i32,
        /// Chosen by the client: name, map, day, preview.
        #[ts(type = "unknown")]
        details: Value,
        updated: Millis,
    }

    SharedMap {
        id: Uuid,
        name: String,
        description: String,
        author: String,
        size: i32,
        sha256: String,
        bytes: i32,
        downloads: i32,
        public: bool,
        updated: Millis,
    }

    /// A castle as its builder laid it out, in tiles from the north-west corner of the yard. The simulation judges it.
    CastlePlan {
        /// An index into the lands of data/challenge.json.
        land: u8,
        /// Kind, x, y, rotation.
        buildings: Vec<[u8; 4]>,
        /// Kind, x, y, 1 on top of a wall, duty. Empty when the castle is somebody else's.
        men: Vec<[u8; 5]>,
    }
    PublishCastle { name: String, plan: CastlePlan }
    CastleSummary {
        code: String,
        name: String,
        /// Empty for the castle of a lord.
        owner: Option<CastleOwner>,
        land: u8,
        /// Ticks until it fell in the best attack so far.
        survived: i32,
        /// Somebody took it, or the army of a lord did when it was new.
        broken: bool,
        attempts: i32,
        /// How many different players took it, and how many good ones it held off.
        breaks: i32,
        held: i32,
        /// Place among the castles that enough players have tried.
        rank: Option<i32>,
        created: Millis,
    }
    CastleOwner { id: Uuid, name: String }
    CastlePage {
        castle: CastleSummary,
        plan: CastlePlan,
        mine: bool,
        /// How the armies of the lords fared when it was published.
        trial: Vec<Trial>,
        /// The fastest, each with their best attack.
        breakers: Vec<CastleAttack>,
        /// The latest. Only for the owner.
        attacks: Vec<CastleAttack>,
    }
    Trial { army: String, side: u8, fell: bool, ticks: i32 }
    CastleAttack {
        /// Also names the replay.
        id: Uuid,
        player: String,
        fell: bool,
        ticks: i32,
        men: i32,
        lost: i32,
        side: u8,
        at: Millis,
    }

    /// `best_ticks` is missing for victories from before times were kept.
    CampaignMission { mission: String, best_ticks: Option<i32> }

    ReportPlayer { user: Uuid, reason: ReportReason, details: String }
    Report {
        id: Uuid,
        by: String,
        user: Uuid,
        name: String,
        reason: ReportReason,
        details: String,
        /// Recent messages the server itself saw.
        chat: Vec<String>,
        at: Millis,
    }
    Sanction { user: Uuid, kind: SanctionKind, hours: u32, reason: String, report: Option<Uuid> }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum FriendState {
    Friends,
    /// You asked.
    Sent,
    /// They asked.
    Received,
    Blocked,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum ReportReason {
    Abuse,
    Cheating,
    Name,
    Spam,
    Other,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export_to = "messages.ts")]
pub enum SanctionKind {
    Mute,
    Ban,
    /// Lifts both.
    Pardon,
}
