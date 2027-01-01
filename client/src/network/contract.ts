import type { ReadonlySignal } from "@preact/signals";
import type { GameLink } from "../game/contract";
import type { MapRules } from "../game/edit";
import type { Recording } from "../simulation/protocol";
import type { MatchInfo, MatchResult, MatchState } from "./online/messages";

/**
 * What the multiplayer screens need from the server. The transport behind it belongs to the network client; the screens
 * never see a socket. Every promise rejects with an `OnlineError` whose code the interface can explain.
 */
export type OnlineErrorCode = "offline" | "wrong_password" | "name_taken" | "weak_password" | "room_full" | "room_gone" | "not_allowed" | "rate_limited" | "version_mismatch" | "session_expired" | "unknown";
export class OnlineError extends Error {
  constructor(readonly code: OnlineErrorCode) { super(code); }
}

export interface Account { id: string; name: string; rating: number; guest: boolean }
export type ConnectionState = "offline" | "connecting" | "online" | "reconnecting" | "lost";

export type RoomMode = "duel" | "teams" | "free_for_all" | "cooperative";
export interface RoomSettings {
  name: string;
  mode: RoomMode;
  /** `MapKind`. */
  map: number;
  size: number;
  seats: number;
  isPrivate: boolean;
  /** Percent of the normal start goods. */
  startGoods: number;
  /** Every few days the weakest realm falls, and nobody makes peace. */
  reckoning: boolean;
  spectators: boolean;
}
export interface RoomSummary extends Omit<RoomSettings, "reckoning"> { id: string; host: string; players: number; started: boolean }
export interface RoomSeat { seat: number; team: number; ready: boolean; player?: { id: string; name: string; rating: number; latency: number }; computer?: { personality: number; difficulty: number } }
export interface Room extends RoomSummary, RoomSettings { code: string; seed: string; hostId: string; seatList: readonly RoomSeat[] }

export interface ChatMessage { id: string; from: string; text: string; at: number; /** Written by the server, such as a player leaving. */ system?: boolean; /** Only allies read it. */ allies?: boolean }
export interface Invitation { from: string; code: string; room: string }
export interface Friend { id: string; name: string; status: "offline" | "online" | "in_match"; /** A request waiting for an answer. */ pending?: "incoming" | "outgoing" }
export interface LeaderboardRow { rank: number; id: string; name: string; rating: number; wins: number; losses: number }
export interface MatchRow { id: string; playedAt: number; map: number; mode: RoomMode; seconds: number; won: boolean; ratingChange: number; opponents: readonly string[]; hasReplay: boolean }

export interface SharedMapRow { id: string; name: string; description: string; author: string; size: number; downloads: number }

export interface OnlineApi {
  readonly connection: ReadonlySignal<ConnectionState>;
  readonly account: ReadonlySignal<Account | undefined>;
  /** Milliseconds to the server and back. */
  readonly latency: ReadonlySignal<number | undefined>;
  readonly room: ReadonlySignal<Room | undefined>;
  /** Chat of the current room, or of the lobby outside one. */
  readonly chat: ReadonlySignal<readonly ChatMessage[]>;
  /** Seconds left to return to an interrupted match. */
  readonly reconnectSeconds: ReadonlySignal<number | undefined>;
  /** True while waiting for a ranked opponent. */
  readonly searching: ReadonlySignal<boolean>;
  /** Pause, votes and missing players of the current match. */
  readonly matchState: ReadonlySignal<MatchState | undefined>;
  /** The seconds by which a watched match is behind, 0 for a player. */
  readonly delay: ReadonlySignal<number>;
  /** How the current match ended. */
  readonly matchOver: ReadonlySignal<{ id: string; result: MatchResult } | undefined>;
  readonly invitations: ReadonlySignal<readonly Invitation[]>;

  signIn(name: string, password: string): Promise<void>;
  register(name: string, password: string): Promise<void>;
  playAsGuest(name: string): Promise<void>;
  signOut(): Promise<void>;

  rooms(): Promise<readonly RoomSummary[]>;
  createRoom(settings: RoomSettings): Promise<void>;
  /** By id from the list or by the code a friend shared. */
  joinRoom(idOrCode: string): Promise<void>;
  leaveRoom(): Promise<void>;
  setReady(ready: boolean): Promise<void>;
  setTeam(seat: number, team: number): Promise<void>;
  /** Host only. `undefined` opens the seat for a player. */
  setComputer(seat: number, computer: { personality: number; difficulty: number } | undefined): Promise<void>;
  kick(seat: number): Promise<void>;
  /** Asks a friend into the current room. */
  invite(friend: string): Promise<void>;
  answerInvitation(invitation: Invitation, accept: boolean): Promise<void>;
  startMatch(): Promise<void>;
  findRanked(): Promise<void>;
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
  leaderboard(): Promise<readonly LeaderboardRow[]>;
  history(): Promise<readonly MatchRow[]>;
  /** Rejects with `version_mismatch` when other rules played the match. */
  replay(match: string): Promise<Recording>;
  /** Maps other players have shared. */
  maps(search: string): Promise<readonly SharedMapRow[]>;
  downloadMap(id: string): Promise<Uint8Array<ArrayBuffer>>;
  /** Puts a map file where everybody can find it. */
  shareMap(file: Uint8Array<ArrayBuffer>, map: { name: string; size: number; rules?: MapRules }): Promise<void>;
}
