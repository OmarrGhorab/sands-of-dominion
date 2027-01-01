import { signal } from "@preact/signals";
import type { GameLink } from "../src/game/contract";
import type { Recording } from "../src/simulation/protocol";
import type { MatchInfo, MatchState } from "../src/network/online/messages";
import { OnlineError, type Account, type ChatMessage, type ConnectionState, type Friend, type Invitation, type OnlineApi, type Room, type RoomSettings, type RoomSummary } from "../src/network/contract";

/** A lobby with nobody in it but this browser, for working on the multiplayer screens without the server. */
export class FixtureOnline implements OnlineApi {
  readonly connection = signal<ConnectionState>("online");
  readonly account = signal<Account | undefined>(undefined);
  readonly latency = signal<number | undefined>(38);
  readonly room = signal<Room | undefined>(undefined);
  readonly chat = signal<readonly ChatMessage[]>([]);
  readonly reconnectSeconds = signal<number | undefined>(undefined);
  readonly searching = signal(false);
  readonly matchState = signal<MatchState | undefined>(undefined);
  readonly delay = signal(0);
  readonly matchOver: OnlineApi["matchOver"] = signal(undefined);
  readonly invitations = signal<readonly Invitation[]>([]);
  readonly #matches = new Set<(link: GameLink, match: MatchInfo) => void>();
  #friends: Friend[] = [{ id: "f1", name: "Nura", status: "online" }, { id: "f2", name: "سالم", status: "in_match" }, { id: "f3", name: "Tarek_77", status: "offline", pending: "incoming" }];
  readonly #rooms: RoomSummary[] = [
    { id: "r1", name: "Evening duel", mode: "duel", map: 1, size: 128, seats: 2, isPrivate: false, startGoods: 100, spectators: true, host: "Nura", players: 1, started: false },
    { id: "r2", name: "تحالف الواحة", mode: "teams", map: 0, size: 192, seats: 4, isPrivate: false, startGoods: 200, spectators: true, host: "سالم", players: 3, started: false },
    { id: "r3", name: "Last keep standing", mode: "free_for_all", map: 3, size: 256, seats: 8, isPrivate: false, startGoods: 100, spectators: true, host: "Ibex", players: 8, started: true },
  ];

  constructor(private readonly start: () => GameLink) {}

  async signIn(name: string, password: string): Promise<void> { if (password === "wrongpass") throw new OnlineError("wrong_password"); this.account.value = { id: "me", name, rating: 1240, guest: false }; }
  async register(name: string): Promise<void> { if (name === "Nura") throw new OnlineError("name_taken"); this.account.value = { id: "me", name, rating: 1000, guest: false }; }
  async playAsGuest(name: string): Promise<void> { this.account.value = { id: "me", name, rating: 1000, guest: true }; }
  async signOut(): Promise<void> { this.account.value = undefined; }

  async rooms(): Promise<readonly RoomSummary[]> { return this.#rooms; }
  async createRoom(settings: RoomSettings): Promise<void> { this.#enter({ ...settings, id: "mine", host: this.#name, players: 1, started: false }, "me"); }
  async joinRoom(idOrCode: string): Promise<void> { const found = this.#rooms.find(({ id }) => id === idOrCode); if (!found) throw new OnlineError("room_gone"); this.#enter({ ...found, reckoning: found.mode === "free_for_all", players: found.players + 1 }, "host"); }
  async leaveRoom(): Promise<void> { this.room.value = undefined; this.chat.value = []; }
  async setReady(ready: boolean): Promise<void> { this.#seats((seat) => (seat.player?.id === "me" ? { ...seat, ready } : seat)); }
  async setTeam(seat: number, team: number): Promise<void> { this.#seats((one) => (one.seat === seat ? { ...one, team } : one)); }
  async setComputer(seat: number, computer: { personality: number; difficulty: number } | undefined): Promise<void> { this.#seats(({ computer: _, ...one }) => (one.seat === seat && computer ? { ...one, computer, ready: true } : one.seat === seat ? { ...one, ready: false } : one)); }
  async kick(seat: number): Promise<void> { this.#seats(({ player, ...one }) => (one.seat === seat || !player ? one : { ...one, player })); }
  async startMatch(): Promise<void> { const link = this.start(); for (const listener of this.#matches) listener(link, { id: "m", mode: "1v1", style: "duel", ranked: false, map: 1, size: 128, you: 0, players: [], spectators: true }); this.matchState.value = { loading: false, paused: false, votes: [], votes_needed: 2, missing: [] }; }
  async findRanked(): Promise<void> { this.searching.value = true; }
  async stopSearching(): Promise<void> { this.searching.value = false; }
  onMatch(listener: (link: GameLink, match: MatchInfo) => void): () => void { this.#matches.add(listener); return () => this.#matches.delete(listener); }
  async spectate(): Promise<void> { await this.startMatch(); }
  async invite(): Promise<void> { /* Nobody is there to answer. */ }
  async answerInvitation(invitation: Invitation, accept: boolean): Promise<void> { this.invitations.value = this.invitations.peek().filter((one) => one !== invitation); if (accept) await this.joinRoom(invitation.code); }
  async votePause(pause: boolean): Promise<void> { const state = this.matchState.peek(); if (state) this.matchState.value = state.votes.length ? { ...state, paused: pause, votes: [] } : { ...state, votes: [0] }; }
  async replay(): Promise<Recording> { throw new OnlineError("version_mismatch"); }
  async maps(): ReturnType<OnlineApi["maps"]> { return [{ id: "s1", name: "Twin Springs", description: "Two wells, one winner", author: "Nura", size: 128, downloads: 41 }]; }
  async downloadMap(): Promise<Uint8Array<ArrayBuffer>> { throw new OnlineError("unknown"); }
  async shareMap(): Promise<void> { /* Nobody is there to see it. */ }
  async reconnect(): Promise<void> { this.connection.value = "online"; this.reconnectSeconds.value = undefined; }

  async sendChat(text: string, allies = false): Promise<void> { this.chat.value = [...this.chat.peek(), { id: crypto.randomUUID(), from: this.#name, text, at: Date.now(), ...(allies ? { allies } : {}) }]; }
  async friends(): Promise<readonly Friend[]> { return this.#friends; }
  async addFriend(name: string): Promise<void> { this.#friends = [...this.#friends, { id: name, name, status: "offline", pending: "outgoing" }]; }
  async answerFriend(id: string, accept: boolean): Promise<void> { this.#friends = this.#friends.flatMap(({ pending, ...friend }) => (friend.id !== id ? [pending ? { ...friend, pending } : friend] : accept ? [friend] : [])); }
  async removeFriend(id: string): Promise<void> { this.#friends = this.#friends.filter((friend) => friend.id !== id); }
  async leaderboard(): ReturnType<OnlineApi["leaderboard"]> { return ["Ibex", "Nura", "سالم", "Qamar", "Tarek_77"].map((name, i) => ({ rank: i + 1, id: name, name, rating: 1810 - i * 64, wins: 92 - i * 11, losses: 30 + i * 4 })); }
  async history(): ReturnType<OnlineApi["history"]> { return [0, 1, 2].map((i) => ({ id: `m${i}`, playedAt: Date.UTC(2026, 10, 12 + i, 18, 20), map: i, mode: "duel" as const, seconds: 1500 + i * 420, won: i !== 1, ratingChange: i === 1 ? -14 : 17, opponents: [["Nura", "Qamar", "Ibex"][i]!], hasReplay: false })); }

  get #name(): string { return this.account.peek()?.name ?? "Guest"; }
  #enter(summary: RoomSummary & RoomSettings, hostId: string): void {
    const names = hostId === "me" ? [this.#name] : [...["Nura", "سالم", "Ibex"].slice(0, summary.players - 1), this.#name];
    this.room.value = {
      ...summary, code: "K7QX4M", seed: "481516", hostId,
      seatList: Array.from({ length: summary.seats }, (_, seat) => ({ seat, team: summary.mode === "teams" ? seat % 2 : seat, ready: seat < names.length - 1, ...(names[seat] ? { player: { id: names[seat] === this.#name ? "me" : seat === 0 ? "host" : `p${seat}`, name: names[seat], rating: 1240 + seat * 31, latency: 38 + seat * 17 } } : {}) })),
    };
    this.chat.value = [{ id: "1", from: "", text: `${this.#name} → ${summary.name}`, at: Date.now(), system: true }];
  }
  #seats(change: (seat: Room["seatList"][number]) => Room["seatList"][number]): void { const room = this.room.peek(); if (room) this.room.value = { ...room, seatList: room.seatList.map(change) }; }
}
