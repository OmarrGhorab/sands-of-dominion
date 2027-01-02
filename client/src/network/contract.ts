import type { ReadonlySignal } from "@preact/signals";
import type { Army, Castle } from "../challenge/castle";
import type { GameLink } from "../game/contract";
import type { Ends } from "../game/ends";
import type { MapRules } from "../game/edit";
import type { SaveDetails } from "../saves/envelope";
import type { Recording } from "../simulation/protocol";
import type { CastlePage, CastleSummary, Leaderboard, Look, MatchInfo, MatchResult, MatchState, Mode, Office, Person, PlayerPage, PlayerResult, Report, ReportReason, Reward, Sanction, SessionSummary, Style, Week } from "./online/messages";

/**
 * What the multiplayer screens need from the server. The transport behind it belongs to the network client; the screens
 * never see a socket. Every promise rejects with an `OnlineError` whose code the interface can explain.
 */
export type OnlineErrorCode = "offline" | "wrong_password" | "name_taken" | "weak_password" | "room_full" | "room_gone" | "castle_gone" | "not_allowed" | "rate_limited" | "version_mismatch" | "session_expired" | "limit_reached" | "server_full" | "unknown";
export class OnlineError extends Error {
  constructor(readonly code: OnlineErrorCode) { super(code); }
}

export interface Account {
  id: string;
  name: string;
  guest: boolean;
  /** Accounts that came through Google have none. */
  password: boolean;
  moderator: boolean;
  /** An index into `PORTRAITS`. */
  portrait: number;
  look: Look;
  experience: number;
}
export type ConnectionState = "offline" | "connecting" | "online" | "reconnecting" | "lost";

/** An attack on a castle needs no room. */
export type RoomMode = Exclude<Style, "siege">;
export interface RoomSettings extends Ends {
  name: string;
  mode: RoomMode;
  /** `MapKind`. */
  map: number;
  size: number;
  seats: number;
  isPrivate: boolean;
  /** Percent of the normal start goods. */
  startGoods: number;
  /** Bits of `Mechanic`. */
  mechanics: number;
  spectators: boolean;
}
export interface RoomSummary extends Omit<RoomSettings, keyof Ends | "mechanics"> { id: string; host: string; players: number; started: boolean }
export interface RoomPlayer { id: string; name: string; look: Look; rating: number; latency: number; ready: boolean }
export interface RoomSeat {
  seat: number; team: number; player?: RoomPlayer; computer?: { personality: number; difficulty: number };
  /** This castle has a place for a second ruler, who has the other office. `office` is that of `player`. */
  shared?: { office: Office; partner?: RoomPlayer };
}
export interface Room extends RoomSummary, RoomSettings { code: string; seed: string; hostId: string; seatList: readonly RoomSeat[] }

export interface ChatMessage { id: string; from: string; /** Opens the writer's page. */ author?: string; text: string; at: number; /** Written by the server, such as a player leaving. */ system?: boolean; /** Only allies read it. */ allies?: boolean }
export interface Invitation { from: string; code: string; room: string }
export interface Friend { id: string; name: string; status: "offline" | "online" | "in_match"; /** A request waiting for an answer. */ pending?: "incoming" | "outgoing"; blocked?: boolean }
export interface MatchRow { id: string; playedAt: number; map: number; mode: Style; /** What the castle is called, when the match was an attack on one. */ castle?: string; seconds: number; won: boolean; /** Empty when it was never decided. */ place: number | undefined; sides: number; ratingChange: number | undefined; experience: number; /** Lords and deleted accounts have no page. */ opponents: readonly { id: string | undefined; name: string }[]; hasReplay: boolean }
/** Enough to open somebody's page. */
export type Someone = Pick<Person, "id" | "name">;
/** Waiting for a match. */
export interface Queue { mode: Mode; ranked: boolean; /** People in this queue, and how many it takes to start. */ players: number; needed: number; since: number }
/** What a match changed for this player. */
export interface Settled { id: string; result: PlayerResult; reward: Reward }

/** A save in the account, with what it says about itself. */
export interface CloudSaveRow { slot: string; details: SaveDetails }
export interface SharedMapRow { id: string; name: string; description: string; author: string; size: number; downloads: number }

export interface OnlineApi {
  readonly connection: ReadonlySignal<ConnectionState>;
  readonly account: ReadonlySignal<Account | undefined>;
  /** Counts up when a friendship, a block or a request changes. */
  readonly friendsChanged: ReadonlySignal<number>;
  /** Milliseconds to the server and back. */
  readonly latency: ReadonlySignal<number | undefined>;
  readonly room: ReadonlySignal<Room | undefined>;
  /** Chat of the current room, or of the lobby outside one. */
  readonly chat: ReadonlySignal<readonly ChatMessage[]>;
  /** Seconds left to return to an interrupted match. */
  readonly reconnectSeconds: ReadonlySignal<number | undefined>;
  readonly queue: ReadonlySignal<Queue | undefined>;
  /** Pause, votes and missing players of the current match. */
  readonly matchState: ReadonlySignal<MatchState | undefined>;
  /** The seconds by which a watched match is behind, 0 for a player. */
  readonly delay: ReadonlySignal<number>;
  /** How the current match ended. */
  readonly matchOver: ReadonlySignal<{ id: string; result: MatchResult } | undefined>;
  /** Comes before `matchOver` for whoever falls early. From then on the player is free to start another match. */
  readonly settled: ReadonlySignal<Settled | undefined>;
  readonly invitations: ReadonlySignal<readonly Invitation[]>;

  signIn(name: string, password: string): Promise<void>;
  register(name: string, password: string): Promise<void>;
  playAsGuest(name: string): Promise<void>;
  signOut(): Promise<void>;
  /** Where the browser goes to sign in with Google, if this server takes such sign-ins. */
  google(): Promise<string | undefined>;

  rename(name: string): Promise<void>;
  /** Signs every other device out. */
  changePassword(current: string, next: string): Promise<void>;
  /** Where this account is signed in. */
  devices(): Promise<readonly SessionSummary[]>;
  signOutDevice(id: string): Promise<void>;
  /** For good. Confirmed with the password, or with the name where there is none. */
  deleteAccount(confirm: string): Promise<void>;

  rooms(): Promise<readonly RoomSummary[]>;
  createRoom(settings: RoomSettings): Promise<void>;
  /** By id from the list or by the code a friend shared. */
  joinRoom(idOrCode: string): Promise<void>;
  leaveRoom(): Promise<void>;
  setReady(ready: boolean): Promise<void>;
  setTeam(seat: number, team: number): Promise<void>;
  /** Host only. `undefined` opens the seat for a player. */
  setComputer(seat: number, computer: { personality: number; difficulty: number } | undefined): Promise<void>;
  kick(person: string): Promise<void>;
  /** Moves to an open place, or to the open second one in somebody's castle. */
  takeSeat(seat: number): Promise<void>;
  /** Opens or closes the place for a second ruler in this player's own castle. */
  shareCastle(shared: boolean): Promise<void>;
  /** In the shared castle. The other ruler gets the other office. */
  setOffice(office: Office): Promise<void>;
  /** Asks a friend into the current room. */
  invite(friend: string): Promise<void>;
  answerInvitation(invitation: Invitation, accept: boolean): Promise<void>;
  startMatch(): Promise<void>;
  findMatch(mode: Mode, ranked: boolean): Promise<void>;
  stopSearching(): Promise<void>;
  /** Called with the link of every match that begins or resumes. Returns the unsubscribe function. */
  onMatch(listener: (link: GameLink, match: MatchInfo) => void): () => void;
  spectate(roomId: string): Promise<void>;
  reconnect(): Promise<void>;
  /** Everybody has to agree before the match pauses or goes on. */
  votePause(pause: boolean): Promise<void>;

  sendChat(text: string, allies?: boolean): Promise<void>;
  friends(): Promise<readonly Friend[]>;
  addFriend(name: string): Promise<void>;
  answerFriend(id: string, accept: boolean): Promise<void>;
  removeFriend(id: string): Promise<void>;
  /** Hides what they write, ends the friendship, and neither can ask for a new one. */
  block(id: string, blocked: boolean): Promise<void>;
  /** For the moderators. The server adds what this player wrote lately. */
  report(id: string, reason: ReportReason, details: string): Promise<void>;
  /** Moderators only, like the two below. */
  reports(): Promise<readonly Report[]>;
  dismissReport(id: string): Promise<void>;
  sanction(sanction: Sanction): Promise<void>;
  /** Only players who have finished their placement matches. */
  leaderboard(mode: Mode): Promise<Leaderboard>;
  /** Anybody's page. */
  player(id: string): Promise<PlayerPage>;
  /** This player's missions. */
  week(): Promise<Week>;
  /** Rejects with `not_allowed` what has not been earned. */
  dress(look: Partial<Look & { portrait: number }>): Promise<void>;
  history(): Promise<readonly MatchRow[]>;
  /** Rejects with `version_mismatch` when other rules played the match. */
  replay(match: string): Promise<Recording>;
  cloudSaves(): Promise<readonly CloudSaveRow[]>;
  /** The same file again takes no second place. */
  keepSave(file: Uint8Array<ArrayBuffer>, details: SaveDetails): Promise<void>;
  fetchSave(slot: string): Promise<Uint8Array<ArrayBuffer>>;
  removeCloudSave(slot: string): Promise<void>;
  /** Maps other players have shared. */
  maps(search: string): Promise<readonly SharedMapRow[]>;
  downloadMap(id: string): Promise<Uint8Array<ArrayBuffer>>;
  /** Puts a map file where everybody can find it. */
  shareMap(file: Uint8Array<ArrayBuffer>, map: { name: string; size: number; rules?: MapRules }): Promise<void>;
  /** One of the player's own. Copies others have made stay theirs. */
  withdrawMap(id: string): Promise<void>;

  /** Castles to break. This and a castle's page need no account. */
  castles(show: "ranked" | "new" | "lords"): Promise<readonly CastleSummary[]>;
  castle(code: string): Promise<CastlePage>;
  myCastles(): Promise<readonly CastleSummary[]>;
  /** The server tries it first, which takes some seconds. Rejects with `limit_reached` when there are too many already. */
  publishCastle(name: string, castle: Castle): Promise<CastlePage>;
  withdrawCastle(code: string): Promise<void>;
  /** The attack is a match, and begins like one. */
  besiege(code: string, army: Army): Promise<void>;
}
