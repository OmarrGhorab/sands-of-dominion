import { batch, signal } from "@preact/signals";
import type { Army, Castle } from "../../challenge/castle";
import type { GameLink } from "../../game/contract";
import type { MapRules } from "../../game/edit";
import type { SaveDetails } from "../../saves/envelope";
import { engineVersion } from "../../simulation/load";
import type { Recorded, Recording } from "../../simulation/protocol";
import {
  OnlineError, type Account, type ChatMessage, type CloudSaveRow, type ConnectionState, type Friend, type Invitation, type MatchRow, type OnlineApi, type Queue, type Room, type RoomMode,
  type RoomPlayer, type RoomSeat, type RoomSettings, type RoomSummary, type Settled, type SharedMapRow,
} from "../contract";
import { rulersOf } from "../rooms";
import { Api, sha256 } from "./api";
import { OnlineLink } from "./link";
import type * as wire from "./messages";
import { Socket, type SocketState } from "./socket";

const CONNECTION: Record<SocketState, ConnectionState> = { closed: "offline", connecting: "connecting", open: "online", reconnecting: "reconnecting", lost: "lost" };
const CHAT_KEPT = 200;
/** Remembers that this browser has a session, so that strangers cause no failing request on every visit. */
const SIGNED_IN = "sod.online.signed-in";

/** What is missing for the server is a room, unless a castle was asked for. */
const noCastle = (error: unknown): never => { throw error instanceof OnlineError && error.code === "room_gone" ? new OnlineError("castle_gone") : error; };

/** The server behind the multiplayer screens. Everything beyond `OnlineApi` is for screens that want more. */
export class Online implements OnlineApi {
  readonly connection = signal<ConnectionState>("offline");
  readonly account = signal<Account | undefined>(undefined);
  readonly room = signal<Room | undefined>(undefined);
  readonly chat = signal<readonly ChatMessage[]>([]);
  readonly reconnectSeconds = signal<number | undefined>(undefined);
  readonly queue = signal<Queue | undefined>(undefined);

  /** Milliseconds to the server and back. */
  readonly latency = signal<number | undefined>(undefined);
  readonly matchState = signal<wire.MatchState | undefined>(undefined);
  readonly delay = signal(0);
  readonly matchOver = signal<{ id: string; result: wire.MatchResult } | undefined>(undefined);
  readonly settled = signal<Settled | undefined>(undefined);
  readonly invitations = signal<readonly Invitation[]>([]);
  /** Counts up whenever the list of friends should be loaded again. */
  readonly friendsChanged = signal(0);

  readonly api: Api;
  readonly #socket: Socket;
  readonly #listeners = new Set<(link: GameLink, match: wire.MatchInfo) => void>();
  #link: OnlineLink | undefined;
  /** A match that waits for this player to return. */
  #waiting: wire.MatchInfo | undefined;
  #grace = 0;
  #countdown: ReturnType<typeof setInterval> | undefined;
  #chatPlace = "lobby";

  /** `server` is an origin such as `https://api.example`. Without `VITE_SERVER_URL` it is the one that served the page. */
  constructor(server: string = (import.meta.env.VITE_SERVER_URL as string | undefined) || location.origin) {
    this.api = new Api(server);
    this.#socket = new Socket(server, () => this.api.token(), {
      state: (state) => this.#connection(state),
      message: (message) => batch(() => this.#message(message)),
      frame: (frame) => this.#link?.receive(frame),
      latency: (milliseconds) => { this.latency.value = milliseconds; },
    });
  }

  /** Continues the session of the last visit, or the one Google has just opened. Call once at the start. */
  async resume(): Promise<void> {
    if (!cameFromGoogle() && !remembered()) return;
    try {
      await this.#enter(await this.api.refresh());
    } catch (error) {
      // Being offline says nothing about the session.
      if (error instanceof OnlineError && error.code === "session_expired") remember(false);
      else throw error;
    }
  }

  async signIn(name: string, password: string): Promise<void> { await this.#enter(await this.api.signIn(name, password)); }
  async register(name: string, password: string): Promise<void> { await this.#enter(await this.api.register(name, password)); }
  async playAsGuest(name: string): Promise<void> { await this.#enter(await this.api.guest(name)); }
  async signOut(): Promise<void> {
    this.#socket.close();
    remember(false);
    this.#link?.close();
    this.#forget();
    await this.api.signOut();
  }
  async google(): Promise<string | undefined> { return (await this.api.info()).google ? this.api.googleUrl : undefined; }

  async rename(name: string): Promise<void> { this.account.value = accountOf(await this.api.updateMe({ name })); }
  changePassword(current: string, next: string): Promise<void> { return this.api.changePassword(current, next); }
  devices(): Promise<readonly wire.SessionSummary[]> { return this.api.sessions(); }
  signOutDevice(id: string): Promise<void> { return this.api.endSession(id); }
  async deleteAccount(confirm: string): Promise<void> {
    await this.api.deleteMe(confirm);
    // There is nothing left to sign out of, but this also clears the cookie.
    await this.signOut();
  }

  async rooms(): Promise<readonly RoomSummary[]> {
    return (await this.api.rooms()).map((room) => ({
      id: room.code, name: room.name, host: room.host, mode: room.style as RoomMode, map: room.map, size: room.size, seats: room.slots, isPrivate: false,
      startGoods: room.start_scale, spectators: room.spectators, players: room.players, started: room.playing,
    }));
  }
  createRoom({ name, mode, map, size, seats, isPrivate, startGoods, reckoning, land, riches, mechanics, spectators }: RoomSettings): Promise<void> {
    const settings: wire.RoomSettings = { name, style: mode, public: !isPrivate, map, size, seed: null, start_scale: startGoods, no_fog: false, reckoning, land, riches, mechanics, spectators };
    return this.#socket.request({ type: "create_room", settings, players: seats });
  }
  joinRoom(idOrCode: string): Promise<void> { return this.#socket.request({ type: "join_room", code: idOrCode, spectate: false }); }
  leaveRoom(): Promise<void> { return this.#socket.request({ type: "leave_room" }); }
  setReady(ready: boolean): Promise<void> { return this.#socket.request({ type: "ready", ready }); }
  setTeam(seat: number, team: number): Promise<void> { return this.#socket.request({ type: "set_banner", slot: seat, team, color: this.#room?.slots[seat]?.color ?? seat }); }
  setColor(seat: number, color: number): Promise<void> { return this.#socket.request({ type: "set_banner", slot: seat, team: this.#room?.slots[seat]?.team ?? seat, color }); }
  setComputer(seat: number, computer: { personality: number; difficulty: number } | undefined): Promise<void> {
    return this.#socket.request({ type: "set_slot", slot: seat, occupant: computer ? { kind: "computer", ...computer } : { kind: "open" } });
  }
  kick(person: string): Promise<void> { return this.#socket.request({ type: "kick", user: person }); }
  takeSeat(seat: number): Promise<void> { return this.#socket.request({ type: "take_slot", slot: seat }); }
  shareCastle(shared: boolean): Promise<void> { return this.#socket.request({ type: "share_castle", shared }); }
  setOffice(office: wire.Office): Promise<void> { return this.#socket.request({ type: "set_office", office }); }
  invite(friend: string): Promise<void> { return this.#socket.request({ type: "invite", user: friend }); }
  async answerInvitation(invitation: Invitation, accept: boolean): Promise<void> {
    this.invitations.value = this.invitations.peek().filter((one) => one !== invitation);
    if (accept) await this.joinRoom(invitation.code);
  }
  startMatch(): Promise<void> { return this.#socket.request({ type: "start" }); }

  findMatch(mode: wire.Mode, ranked: boolean): Promise<void> { return this.#socket.request({ type: "join_queue", mode, ranked }); }
  stopSearching(): Promise<void> { return this.#socket.request({ type: "leave_queue" }); }

  onMatch(listener: (link: GameLink, match: wire.MatchInfo) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  /** Enters a room as a spectator. The match opens at once if it runs, otherwise when it starts. */
  spectate(roomId: string): Promise<void> { return this.#socket.request({ type: "join_room", code: roomId, spectate: true }); }
  votePause(pause: boolean): Promise<void> { return this.#socket.request({ type: "vote_pause", pause }); }

  /** Returns to the server, and into the match that waits for this player. */
  async reconnect(): Promise<void> {
    await this.#socket.connect();
    const waiting = this.#waiting;
    if (waiting) this.#open(waiting);
  }

  sendChat(text: string, allies = false): Promise<void> {
    return this.#socket.request({ type: "chat", channel: this.#link?.active && this.#link.info.you !== null ? (allies ? "team" : "match") : this.#room ? "room" : "lobby", text });
  }

  async friends(): Promise<readonly Friend[]> {
    return (await this.api.friends()).map(({ id, name, state, presence }) => ({
      id, name, status: presence === "in_room" ? "online" : presence,
      ...(state === "received" ? { pending: "incoming" } : state === "sent" ? { pending: "outgoing" } : state === "blocked" ? { blocked: true } : {}),
    }));
  }
  addFriend(name: string): Promise<void> { return this.api.addFriend(name); }
  async answerFriend(id: string, accept: boolean): Promise<void> {
    if (!accept) return this.api.removeFriend(id);
    const friend = (await this.api.friends()).find((one) => one.id === id);
    if (!friend) throw new OnlineError("unknown");
    await this.api.addFriend(friend.name);
  }
  removeFriend(id: string): Promise<void> { return this.api.removeFriend(id); }
  block(id: string, blocked: boolean): Promise<void> { return blocked ? this.api.block(id) : this.api.unblock(id); }
  report(id: string, reason: wire.ReportReason, details: string): Promise<void> { return this.api.report(id, reason, details); }
  reports(): Promise<readonly wire.Report[]> { return this.api.reports(); }
  dismissReport(id: string): Promise<void> { return this.api.dismissReport(id); }
  sanction(sanction: wire.Sanction): Promise<void> { return this.api.sanction(sanction); }

  leaderboard(mode: wire.Mode): Promise<wire.Leaderboard> { return this.api.leaderboard(mode); }
  player(id: string): Promise<wire.PlayerPage> { return this.api.player(id); }
  week(): Promise<wire.Week> { return this.api.week(); }
  async dress({ portrait, ...look }: Partial<wire.Look & { portrait: number }>): Promise<void> {
    this.account.value = accountOf(await this.api.updateMe({ ...look, ...(portrait === undefined ? {} : { avatar: portrait }) }));
  }
  async history(): Promise<readonly MatchRow[]> {
    const me = this.account.peek()?.id;
    if (!me) throw new OnlineError("session_expired");
    return (await this.api.history(me)).map((match) => {
      const team = match.players.find(({ user }) => user === me)?.team;
      return {
        id: match.id, playedAt: match.ended, map: match.map, mode: match.style, seconds: Math.round(match.ticks / 20), won: match.outcome === "victory",
        place: match.place || undefined, sides: new Set(match.players.map((player) => player.team)).size, experience: match.experience,
        ratingChange: match.rating ? match.rating.after - match.rating.before : undefined, opponents: match.players.filter((player) => player.team !== team).map(({ user, name }) => ({ id: user ?? undefined, name })),
        hasReplay: match.replay, ...(match.castle ? { castle: match.castle } : {}),
      };
    });
  }

  async cloudSaves(): Promise<readonly CloudSaveRow[]> { return (await this.api.saves()).map(({ slot, details }) => ({ slot, details: details as SaveDetails })); }
  async keepSave(file: Uint8Array<ArrayBuffer>, details: SaveDetails): Promise<void> { await this.api.uploadSave((await sha256(file)).slice(0, 32), file, details); }
  fetchSave(slot: string): Promise<Uint8Array<ArrayBuffer>> { return this.api.downloadSave(slot); }
  removeCloudSave(slot: string): Promise<void> { return this.api.deleteSave(slot); }

  withdrawMap(id: string): Promise<void> { return this.api.deleteMap(id); }
  maps(search: string): Promise<readonly SharedMapRow[]> { return this.api.maps({ search }); }
  downloadMap(id: string): Promise<Uint8Array<ArrayBuffer>> { return this.api.downloadMap(id); }
  async shareMap(file: Uint8Array<ArrayBuffer>, { name, size, rules }: { name: string; size: number; rules?: MapRules }): Promise<void> {
    await this.api.uploadMap(file, { name, size, description: rules?.description ?? "", public: true });
  }

  castles(show: "ranked" | "new" | "lords"): Promise<readonly wire.CastleSummary[]> { return this.api.castles(show); }
  castle(code: string): Promise<wire.CastlePage> { return this.api.castle(code).catch(noCastle); }
  myCastles(): Promise<readonly wire.CastleSummary[]> { return this.api.myCastles(); }
  publishCastle(name: string, { land, buildings, men }: Castle): Promise<wire.CastlePage> {
    return this.api.publishCastle({ name, plan: { land, buildings: buildings.map(([...one]) => one), men: men.map(([...one]) => one) } });
  }
  withdrawCastle(code: string): Promise<void> { return this.api.withdrawCastle(code); }
  besiege(code: string, { side, troops }: Army): Promise<void> { return this.#socket.request({ type: "besiege", castle: code, side, troops: troops.map(([kind, count]) => [kind, count]) }).catch(noCastle); }

  async replay(match: string): Promise<Recording> {
    const file = JSON.parse(await this.api.replay(match)) as { engine: string; config: number[]; ticks: number; commands: [number, number, number[]][] };
    if (file.engine !== await engineVersion()) throw new OnlineError("version_mismatch");
    return { start: { config: file.config }, ticks: file.ticks, commands: file.commands.map(([tick, player, words]): Recorded => [tick, player, ...words]) };
  }

  #room: wire.Room | undefined;

  async #enter({ profile }: wire.Session): Promise<void> {
    remember(true);
    // A new account on an open connection would keep playing as the old one.
    this.#socket.close();
    this.account.value = accountOf(profile);
    await this.#socket.connect();
  }

  #connection(state: SocketState): void {
    batch(() => {
      this.connection.value = CONNECTION[state];
      if (state === "open") return;
      this.queue.value = undefined;
      this.latency.value = undefined;
      this.#link?.interrupted();
      // The place in the match is kept for a while, whether or not the connection returns by itself.
      if (state === "reconnecting" && this.#link?.active && this.#link.fighting) this.#wait(this.#link.info, this.#grace);
    });
  }

  #message(message: wire.ServerMessage): void {
    switch (message.type) {
      case "welcome": return this.#welcome(message);
      case "room": return this.#setRoom(message.room);
      case "room_left": return this.#setRoom(undefined);
      case "chat": return this.#hear(message.from, message.text, message.channel === "team");
      case "queue": this.queue.value = { mode: message.mode, ranked: message.ranked, players: message.players, needed: message.needed, since: Date.now() - message.waiting * 1000 }; return;
      case "queue_left": this.queue.value = undefined; return;
      case "match_found":
        this.queue.value = undefined;
        return this.#open(message.match);
      case "match_joined": this.delay.value = message.delay; return;
      case "match_state": this.matchState.value = message.state; return;
      case "settled": return this.#settle(message);
      case "match_ended":
        this.matchOver.value = { id: message.id, result: message.result };
        if (this.#waiting?.id === message.id) this.#wait(undefined);
        if (this.#link?.info.id === message.id) { this.#link.ended = true; this.matchState.value = undefined; }
        return;
      case "invitation": this.invitations.value = [...this.invitations.peek(), { from: message.from.name, code: message.code, room: message.room }]; return;
      case "presence":
      case "friends_changed": this.friendsChanged.value++; return;
      // `done` and answers to requests end in the socket.
      case "restarting":
      case "done": return;
      case "error": console.warn(`The server refused something: ${message.code}, ${message.message}`); return;
    }
  }

  #welcome({ room, match, return_within }: Extract<wire.ServerMessage, { type: "welcome" }>): void {
    this.#grace = return_within;
    this.#setRoom(room ?? undefined);
    const link = this.#link;
    if (link?.active && (link.info.id === match?.id || !link.fighting)) {
      this.#wait(undefined);
      link.join();
    } else this.#wait(match ?? undefined, return_within);
  }

  #setRoom(room: wire.Room | undefined): void {
    this.#room = room;
    this.room.value = room && roomFor(room);
    if (room) this.#chatIn(room.code);
    else if (!this.#link?.active) this.#chatIn("lobby");
  }

  #chatIn(place: string): void {
    if (this.#chatPlace === place) return;
    this.#chatPlace = place;
    this.chat.value = [];
  }

  /** This player's part in a match is over, even if others still fight. */
  #settle({ id, result, reward }: Settled): void {
    this.settled.value = { id, result, reward };
    if (this.#waiting?.id === id) this.#wait(undefined);
    const account = this.account.peek();
    if (account) this.account.value = { ...account, experience: reward.after };
  }

  #hear({ id: author, name: from }: wire.Person, text: string, allies: boolean): void {
    this.chat.value = [...this.chat.peek().slice(1 - CHAT_KEPT), { id: crypto.randomUUID(), from, author, text, at: Date.now(), ...(allies ? { allies } : {}) }];
  }

  #open(info: wire.MatchInfo): void {
    this.#wait(undefined);
    this.#link?.close();
    this.matchOver.value = undefined;
    this.settled.value = undefined;
    this.matchState.value = undefined;
    this.delay.value = 0;
    if (!this.#room) this.#chatIn(info.id);
    const link = new OnlineLink(info, {
      frame: (bytes) => this.#socket.frame(bytes),
      join: () => void this.#socket.request({ type: "join_match", id: info.id }).catch((error: unknown) => console.warn("The match could not be joined", error)),
      leave: () => this.#leave(link),
    });
    this.#link = link;
    for (const listener of this.#listeners) listener(link, info);
  }

  #leave(link: OnlineLink): void {
    if (this.#link === link) this.#link = undefined;
    if (!this.#room) this.#chatIn("lobby");
    if (link.ended || this.connection.peek() !== "online") return;
    const request = (type: "leave_match" | "resign"): void => void this.#socket.request({ type }).catch(() => { /* The match has just ended. */ });
    // The defeated have nothing to return to, so they give up their place and are free for the next match.
    if (link.info.you !== null && !link.fighting) request("resign");
    else if (link.info.you !== null) this.#wait(link.info, this.#grace);
    request("leave_match");
  }

  /** Counts down the time to return to a match. */
  #wait(match: wire.MatchInfo | undefined, seconds = 0): void {
    clearInterval(this.#countdown);
    this.#waiting = match;
    this.reconnectSeconds.value = match && seconds;
    if (!match) return;
    const until = Date.now() + seconds * 1000;
    this.#countdown = setInterval(() => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left > 0) this.reconnectSeconds.value = left;
      else this.#wait(undefined);
    }, 1000);
  }

  #forget(): void {
    batch(() => {
      this.#wait(undefined);
      this.#link = undefined;
      this.#setRoom(undefined);
      this.account.value = undefined;
      this.matchOver.value = undefined;
      this.settled.value = undefined;
      this.matchState.value = undefined;
      this.invitations.value = [];
      this.chat.value = [];
    });
  }
}

const accountOf = ({ id, name, guest, password, moderator, avatar, look, experience }: wire.Profile): Account => ({ id, name, guest, password, moderator, portrait: avatar, look, experience });

function roomFor({ code, host, settings, slots, playing }: wire.Room): Room {
  // The host is ready by starting.
  const person = (one: wire.Occupant): RoomPlayer | undefined => (one.kind === "human" ? { id: one.user, name: one.name, look: one.look, rating: one.rating, latency: one.latency, ready: one.ready || one.user === host } : undefined);
  const seatList = slots.flatMap(({ occupant, partner, office, team }, seat): RoomSeat[] => {
    switch (occupant.kind) {
      case "closed": return [];
      case "open": return [{ seat, team }];
      case "computer": return [{ seat, team, computer: { personality: occupant.personality, difficulty: occupant.difficulty } }];
      case "human": {
        const second = person(partner);
        return [{ seat, team, player: person(occupant)!, ...(partner.kind !== "closed" && { shared: { office, ...(second && { partner: second }) } }) }];
      }
    }
  });
  return {
    id: code, code, name: settings.name, mode: settings.style as RoomMode, map: settings.map, size: settings.size, seats: seatList.length, isPrivate: !settings.public,
    startGoods: settings.start_scale, reckoning: settings.reckoning, land: settings.land, riches: settings.riches, mechanics: settings.mechanics, spectators: settings.spectators, seed: settings.seed === null ? "" : String(settings.seed), hostId: host,
    host: seatList.flatMap(rulersOf).find(({ id }) => id === host)?.name ?? "", players: seatList.filter(({ player, computer }) => player || computer).length,
    started: playing !== null, seatList,
  };
}

/** The server sends the browser back with a word about the sign-in, which has no place in a bookmark. */
function cameFromGoogle(): boolean {
  const address = new URL(location.href);
  const answer = address.searchParams.get("sign_in");
  if (answer === null) return false;
  address.searchParams.delete("sign_in");
  history.replaceState(history.state, "", address);
  return answer === "done";
}

function remembered(): boolean {
  try { return localStorage.getItem(SIGNED_IN) !== null; } catch { return false; }
}
/** Without storage the player signs in again next time. */
function remember(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN, "1");
    else localStorage.removeItem(SIGNED_IN);
  } catch { /* Storage may be forbidden. */ }
}
