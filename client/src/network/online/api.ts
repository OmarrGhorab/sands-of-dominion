import { OnlineError, type OnlineErrorCode } from "../contract";
import type {
  Achievement, ApiError, CampaignMission, CastlePage, CastleSummary, CloudSave, ErrorCode, Friend, HistoryEntry, Leaderboard, LiveMatch, Mode, PlayerPage,
  Profile, PublishCastle, Report, ReportReason, RoomSummary, Sanction, ServerInfo, Session, SessionSummary, SharedMap, UpdateProfile, Week,
} from "./messages";

const CODES: Partial<Record<ErrorCode, OnlineErrorCode>> = {
  invalid_credentials: "wrong_password", name_taken: "name_taken", weak_password: "weak_password", room_full: "room_full", not_found: "room_gone",
  forbidden: "not_allowed", banned: "not_allowed", muted: "not_allowed", not_ready: "not_allowed", already_playing: "not_allowed",
  too_many_requests: "rate_limited", version_mismatch: "version_mismatch", session_expired: "session_expired", not_signed_in: "session_expired",
  unavailable: "offline", limit_reached: "limit_reached", server_full: "server_full",
};

/** A refusal by the server. `code` is what the screens explain, `reason` is the server's own, finer word. */
export class ServerError extends OnlineError {
  constructor(readonly reason: ErrorCode, message: string) {
    super(CODES[reason] ?? "unknown");
    this.message = message;
  }
}

/** Renew a little early, so that a token never expires on its way. */
const MARGIN_MS = 60_000;

/**
 * Typed calls to `/api`. The access token lives only in memory. The browser keeps the refresh token in a cookie that
 * scripts cannot read.
 */
export class Api {
  #session: Session | undefined;
  #refreshing: Promise<Session> | undefined;

  constructor(readonly server: string) {}

  get profile(): Profile | undefined { return this.#session?.profile; }

  async register(name: string, password: string, email: string | null = null): Promise<Session> {
    // A guest who registers keeps the same account, so the token goes along.
    const token = this.#session?.profile.guest ? await this.token() : undefined;
    return this.#open("/auth/register", { name, password, email }, token);
  }
  signIn(login: string, password: string): Promise<Session> { return this.#open("/auth/sign-in", { login, password }); }
  guest(name: string | null = null): Promise<Session> { return this.#open("/auth/guest", { name }); }
  async signOut(): Promise<void> {
    this.#session = undefined;
    await this.#fetch("POST", "/auth/sign-out");
  }
  /** Continues the session of an earlier visit. Several callers at once share one request. */
  refresh(): Promise<Session> {
    this.#refreshing ??= this.#open("/auth/refresh", undefined).finally(() => { this.#refreshing = undefined; });
    return this.#refreshing;
  }
  async token(): Promise<string> {
    const session = this.#session;
    return (session && session.expires - Date.now() > MARGIN_MS ? session : await this.refresh()).token;
  }
  /** Where the browser goes to sign in with Google. Only if `info().google`. */
  get googleUrl(): string { return `${this.server}/api/auth/google/start`; }

  info(): Promise<ServerInfo> { return this.#json("GET", "/info", undefined, false); }
  rooms(): Promise<RoomSummary[]> { return this.#json("GET", "/rooms", undefined, false); }
  matches(): Promise<LiveMatch[]> { return this.#json("GET", "/matches", undefined, false); }
  leaderboard(mode: Mode, page = 0): Promise<Leaderboard> { return this.#json("GET", `/leaderboard?mode=${mode}&page=${page}`, undefined, false); }

  me(): Promise<Profile> { return this.#json("GET", "/me"); }
  updateMe(changes: Partial<UpdateProfile>): Promise<Profile> { return this.#json("PATCH", "/me", changes); }
  changePassword(current: string, next: string): Promise<void> { return this.#send("PUT", "/auth/password", { current, new: next }); }
  deleteMe(confirm: string): Promise<void> { return this.#send("DELETE", "/me", { confirm }); }
  sessions(): Promise<SessionSummary[]> { return this.#json("GET", "/auth/sessions"); }
  endSession(id: string): Promise<void> { return this.#send("DELETE", `/auth/sessions/${id}`); }
  settings(): Promise<Record<string, unknown> | null> { return this.#json("GET", "/me/settings"); }
  saveSettings(settings: Record<string, unknown>): Promise<void> { return this.#send("PUT", "/me/settings", settings); }

  player(id: string): Promise<PlayerPage> { return this.#json("GET", `/players/${id}`); }
  history(player: string, page = 0): Promise<HistoryEntry[]> { return this.#json("GET", `/players/${player}/matches?page=${page}`); }
  /** The replay as JSON text, see docs/NETWORK_PROTOCOL.md. */
  async replay(match: string): Promise<string> {
    const file = (await this.#authorized("GET", `/matches/${match}/replay`)).body!;
    return new Response(file.pipeThrough(new DecompressionStream("gzip"))).text();
  }

  friends(): Promise<Friend[]> { return this.#json("GET", "/me/friends"); }
  /** Asks, or accepts if the other one asked first. */
  addFriend(name: string): Promise<void> { return this.#send("POST", "/me/friends", { name }); }
  removeFriend(id: string): Promise<void> { return this.#send("DELETE", `/me/friends/${id}`); }
  block(id: string): Promise<void> { return this.#send("PUT", `/me/blocks/${id}`); }
  unblock(id: string): Promise<void> { return this.#send("DELETE", `/me/blocks/${id}`); }
  report(user: string, reason: ReportReason, details: string): Promise<void> { return this.#send("POST", "/reports", { user, reason, details }); }

  campaign(): Promise<CampaignMission[]> { return this.#json("GET", "/me/campaign"); }
  saveMission(mission: CampaignMission): Promise<void> { return this.#send("PUT", "/me/campaign", mission); }
  week(): Promise<Week> { return this.#json("GET", "/me/missions"); }
  achievements(): Promise<Achievement[]> { return this.#json("GET", "/me/achievements"); }
  /** For achievements of single player. The server itself gives the online ones. */
  claimAchievement(id: string): Promise<void> { return this.#send("PUT", `/me/achievements/${id}`); }

  saves(): Promise<CloudSave[]> { return this.#json("GET", "/me/saves"); }
  async uploadSave(slot: string, file: Uint8Array<ArrayBuffer>, details: unknown): Promise<void> {
    await this.#authorized("PUT", `/me/saves/${slot}`, await upload(file, { details }));
  }
  downloadSave(slot: string): Promise<Uint8Array<ArrayBuffer>> { return this.#bytes(`/me/saves/${slot}`); }
  deleteSave(slot: string): Promise<void> { return this.#send("DELETE", `/me/saves/${slot}`); }

  maps(query: { search?: string; mine?: boolean; page?: number } = {}): Promise<SharedMap[]> {
    const parameters = new URLSearchParams({ search: query.search ?? "", mine: String(query.mine ?? false), page: String(query.page ?? 0) });
    return this.#json("GET", `/maps?${parameters}`);
  }
  async uploadMap(file: Uint8Array<ArrayBuffer>, map: Pick<SharedMap, "name" | "description" | "size" | "public">): Promise<string> {
    return (await this.#authorized("POST", "/maps", await upload(file, map))).json() as Promise<string>;
  }
  downloadMap(id: string): Promise<Uint8Array<ArrayBuffer>> { return this.#bytes(`/maps/${id}`); }
  publishMap(id: string, isPublic: boolean): Promise<void> { return this.#send("PATCH", `/maps/${id}`, { public: isPublic }); }
  deleteMap(id: string): Promise<void> { return this.#send("DELETE", `/maps/${id}`); }

  castles(show: "ranked" | "new" | "lords", page = 0): Promise<CastleSummary[]> { return this.#json("GET", `/castles?show=${show}&page=${page}`, undefined, false); }
  /** The owner gets the garrison as well, so whoever is signed in says so. */
  castle(code: string): Promise<CastlePage> { return this.#json("GET", `/castles/${encodeURIComponent(code)}`, undefined, this.#session !== undefined); }
  myCastles(): Promise<CastleSummary[]> { return this.#json("GET", "/me/castles"); }
  publishCastle(castle: PublishCastle): Promise<CastlePage> { return this.#json("POST", "/castles", castle); }
  withdrawCastle(code: string): Promise<void> { return this.#send("DELETE", `/castles/${encodeURIComponent(code)}`); }

  reports(): Promise<Report[]> { return this.#json("GET", "/moderation/reports"); }
  dismissReport(id: string): Promise<void> { return this.#send("DELETE", `/moderation/reports/${id}`); }
  sanction(sanction: Sanction): Promise<void> { return this.#send("POST", "/moderation/sanctions", sanction); }

  async #open(path: string, body: unknown, token?: string): Promise<Session> {
    const session = (await (await this.#fetch("POST", path, body, token)).json()) as Session;
    this.#session = session;
    return session;
  }

  async #json<T>(method: string, path: string, body?: unknown, signedIn = true): Promise<T> {
    return (await (signedIn ? this.#authorized(method, path, body) : this.#fetch(method, path, body))).json() as Promise<T>;
  }
  async #send(method: string, path: string, body?: unknown): Promise<void> { await this.#authorized(method, path, body); }
  async #bytes(path: string): Promise<Uint8Array<ArrayBuffer>> { return new Uint8Array(await (await this.#authorized("GET", path)).arrayBuffer()); }
  async #authorized(method: string, path: string, body?: unknown): Promise<Response> { return this.#fetch(method, path, body, await this.token()); }

  async #fetch(method: string, path: string, body?: unknown, token?: string): Promise<Response> {
    const binary = body instanceof Uint8Array;
    const headers = {
      ...(body === undefined ? {} : { "content-type": binary ? "application/octet-stream" : "application/json" }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    };
    let response: Response;
    try {
      response = await fetch(`${this.server}/api${path}`, {
        method, headers, credentials: "include", ...(body === undefined ? {} : { body: binary ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
      });
    } catch {
      throw new OnlineError("offline");
    }
    if (response.ok) return response;
    // A proxy in front may answer with something else than our JSON.
    const error = (await response.json().catch(() => undefined)) as ApiError | undefined;
    throw error?.code ? new ServerError(error.code, error.message) : new OnlineError(response.status >= 500 ? "offline" : "unknown");
  }
}

export async function sha256(file: Uint8Array<ArrayBuffer>): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", file))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The length of the description, the description as JSON, the file. */
async function upload(file: Uint8Array<ArrayBuffer>, details: object): Promise<Uint8Array<ArrayBuffer>> {
  const head = new TextEncoder().encode(JSON.stringify({ ...details, sha256: await sha256(file) }));
  const bytes = new Uint8Array(4 + head.length + file.length);
  new DataView(bytes.buffer).setUint32(0, head.length, true);
  bytes.set(head, 4);
  bytes.set(file, 4 + head.length);
  return bytes;
}
