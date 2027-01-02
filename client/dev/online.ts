import { signal } from "@preact/signals";
import type { GameLink } from "../src/game/contract";
import type { Castle } from "../src/challenge/castle";
import { ATTACKS } from "../src/challenge/trial";
import { BY_FORCE } from "../src/game/ends";
import { ALL_MECHANICS } from "../src/game/mechanics";
import { LORD_CASTLES } from "../src/generated/castles";
import type { Recording } from "../src/simulation/protocol";
import type { CastleAttack, CastlePage, CastleSummary, Look, MatchInfo, MatchState, Mode, Office, PlayerPage, Report, Sanction, SessionSummary } from "../src/network/online/messages";
import { OnlineError, type Account, type ChatMessage, type CloudSaveRow, type ConnectionState, type Friend, type Invitation, type OnlineApi, type Queue, type Room, type RoomPlayer, type RoomSettings, type RoomSummary } from "../src/network/contract";

const PEOPLE: readonly { name: string; look: Look; portrait: number }[] = [
  { name: "Ibex", look: { banner: 13, title: "sultan" }, portrait: 1 }, { name: "Nura", look: { banner: 8, title: "steadfast" }, portrait: 6 }, { name: "سالم", look: { banner: 6, title: "master_builder" }, portrait: 2 },
  { name: "Qamar", look: { banner: 3, title: "" }, portrait: 0 }, { name: "Tarek_77", look: { banner: 1, title: "wanderer" }, portrait: 4 },
];
const LOOK: Look = { banner: 4, title: "well_digger" };
const EXPERIENCE = 9200;

/** Castles with and without a place, and those of the lords. Nobody can take more than one from a list of four. */
const castle = (code: string, name: string, land: number, scores: Partial<CastleSummary> = {}): CastleSummary => ({ code, name, owner: { id: "Nura", name: "Nura" }, land, survived: 6720, broken: true, attempts: 41, breaks: 9, held: 32, rank: null, created: Date.UTC(2026, 11, 28), ...scores });
const CASTLES = {
  ranked: [castle("K7M2PQ", "Gate of Winds", 0, { rank: 1, survived: 12_000, broken: false, breaks: 0, held: 41 }), castle("ZX81AB", "قلعة الصقر", 3, { rank: 2, owner: { id: "سالم", name: "سالم" } }), castle("B2B2B2", "Three rings and a well", 2, { rank: 3, survived: 3100, breaks: 30, held: 11 })],
  new: [castle("NEW123", "First try", 1, { attempts: 1, breaks: 1, held: 0, survived: 2200 })],
  lords: LORD_CASTLES.map(({ key, land }, i) => castle(key.toUpperCase(), key, land, { owner: null, survived: i % 2 ? 12_000 : 7300, broken: !(i % 2), attempts: 120 + i, breaks: i % 2 ? 0 : 14, held: 106 })),
};

/** A lobby with nobody in it but this browser, for working on the multiplayer screens without the server. */
export class FixtureOnline implements OnlineApi {
  readonly connection = signal<ConnectionState>("online");
  readonly account = signal<Account | undefined>(undefined);
  readonly friendsChanged = signal(0);
  readonly latency = signal<number | undefined>(38);
  readonly room = signal<Room | undefined>(undefined);
  readonly chat = signal<readonly ChatMessage[]>([]);
  readonly reconnectSeconds = signal<number | undefined>(undefined);
  readonly queue = signal<Queue | undefined>(undefined);
  readonly matchState = signal<MatchState | undefined>(undefined);
  readonly delay = signal(0);
  readonly matchOver = signal<OnlineApi["matchOver"]["value"]>(undefined);
  readonly settled = signal<OnlineApi["settled"]["value"]>(undefined);
  readonly invitations = signal<readonly Invitation[]>([]);
  readonly #matches = new Set<(link: GameLink, match: MatchInfo) => void>();
  #friends: Friend[] = [{ id: "Nura", name: "Nura", status: "online" }, { id: "سالم", name: "سالم", status: "in_match" }, { id: "Tarek_77", name: "Tarek_77", status: "offline", pending: "incoming" }];
  readonly #rooms: RoomSummary[] = [
    { id: "r1", name: "Evening duel", mode: "duel", map: 1, size: 128, seats: 2, isPrivate: false, startGoods: 100, spectators: true, host: "Nura", players: 1, started: false },
    { id: "r2", name: "تحالف الواحة", mode: "teams", map: 0, size: 192, seats: 4, isPrivate: false, startGoods: 200, spectators: true, host: "سالم", players: 3, started: false },
    { id: "r3", name: "Last keep standing", mode: "free_for_all", map: 3, size: 256, seats: 8, isPrivate: false, startGoods: 100, spectators: true, host: "Ibex", players: 8, started: true },
  ];

  constructor(private readonly start: () => GameLink) {}

  async signIn(name: string, password: string): Promise<void> { if (password === "wrongpass") throw new OnlineError("wrong_password"); this.#welcome(name, false, EXPERIENCE); }
  async register(name: string): Promise<void> { if (name === "Nura") throw new OnlineError("name_taken"); this.#welcome(name, false, 0); }
  async playAsGuest(name: string): Promise<void> { this.#welcome(name, true, 0); }
  async signOut(): Promise<void> { this.account.value = undefined; }
  async google(): Promise<string | undefined> { return "https://accounts.google.test/"; }
  async rename(name: string): Promise<void> { if (name === "Nura") throw new OnlineError("name_taken"); this.#change({ name }); }
  async changePassword(current: string): Promise<void> { if (current === "wrongpass") throw new OnlineError("wrong_password"); this.#devices = this.#devices.filter((device) => device.current); }
  async devices(): Promise<readonly SessionSummary[]> { return this.#devices; }
  async signOutDevice(id: string): Promise<void> { this.#devices = this.#devices.filter((device) => device.id !== id); }
  async deleteAccount(confirm: string): Promise<void> { if (confirm === "wrongpass") throw new OnlineError("wrong_password"); await this.signOut(); }
  #devices: SessionSummary[] = [
    { id: "d1", created: Date.UTC(2026, 10, 2, 9), last_used: Date.UTC(2026, 11, 30, 20, 5), current: true }, { id: "d2", created: Date.UTC(2026, 9, 1, 9), last_used: Date.UTC(2026, 11, 12, 7, 40), current: false },
  ];

  async rooms(): Promise<readonly RoomSummary[]> { return this.#rooms; }
  async createRoom(settings: RoomSettings): Promise<void> { this.#enter({ ...settings, id: "mine", host: this.#name, players: 1, started: false }, "me"); }
  async joinRoom(idOrCode: string): Promise<void> { const found = this.#rooms.find(({ id }) => id === idOrCode); if (!found) throw new OnlineError("room_gone"); this.#enter({ ...found, mechanics: ALL_MECHANICS, ...BY_FORCE, reckoning: found.mode === "free_for_all", players: found.players + 1 }, found.host); }
  async leaveRoom(): Promise<void> { this.room.value = undefined; this.chat.value = []; }
  async setReady(ready: boolean): Promise<void> { this.#seats((seat) => (seat.player?.id === "me" ? { ...seat, player: { ...seat.player, ready } } : seat)); }
  async setTeam(seat: number, team: number): Promise<void> { this.#seats((one) => (one.seat === seat ? { ...one, team } : one)); }
  async setComputer(seat: number, computer: { personality: number; difficulty: number } | undefined): Promise<void> { this.#seats(({ computer: _, ...one }) => (one.seat === seat && computer ? { ...one, computer } : one)); }
  async kick(person: string): Promise<void> { this.#seats(({ player, shared, ...one }) => ({ ...one, ...(player && player.id !== person && { player }), ...(shared && { shared: shared.partner?.id === person ? { office: shared.office } : shared }) })); }
  async takeSeat(): Promise<void> { /* Everybody already sits where they want to. */ }
  async shareCastle(open: boolean): Promise<void> { this.#seats(({ shared, ...seat }) => ({ ...seat, ...(seat.player?.id === "me" ? open && { shared: { office: "general" as const } } : shared && { shared }) })); }
  async setOffice(office: Office): Promise<void> { this.#seats((seat) => (seat.player?.id === "me" && seat.shared ? { ...seat, shared: { ...seat.shared, office } } : seat)); }
  async startMatch(): Promise<void> {
    const link = this.start(), castle = this.room.peek()?.seatList.find(({ shared }) => shared?.partner);
    const players = castle ? [{ slot: 0, user: "me", name: this.#name, look: LOOK, partner: castle.shared!.partner!, office: castle.shared!.office, team: 0, color: 0, personality: 0, difficulty: 0 }] : [];
    for (const listener of this.#matches) listener(link, { id: "m", mode: "1v1", style: "duel", ranked: false, map: 1, size: 128, you: 0, players, spectators: true, castle: null });
    this.matchState.value = { loading: false, paused: false, votes: [], votes_needed: 2, missing: [], away: [], left: [] };
  }
  /** The other ruler of this castle goes, perhaps for good, or returns. */
  depart(away: boolean, left = false): void { const who = ["Nura"]; this.matchState.value = { ...this.matchState.peek()!, away: away ? who : [], left: left ? who : [] }; }
  async findMatch(mode: Mode, ranked: boolean): Promise<void> { this.queue.value = { mode, ranked, players: mode === "ffa" ? 6 : 1, needed: mode === "ffa" ? 10 : 2, since: Date.now() - 42_000 }; }
  async stopSearching(): Promise<void> { this.queue.value = undefined; }
  /** The match of this browser is over, in place seven of ten. */
  settle(): void {
    this.settled.value = {
      id: "m", result: { slot: 0, place: 7, outcome: "defeat", score: 812, kills: 64, losses: 90, buildings_lost: 21, conquests: 1, rating: { before: 1496, after: 1503 } },
      reward: {
        experience: 550, before: EXPERIENCE - 1000, after: EXPERIENCE + 1150, ranked_games: 14, full_week: true, banners: [4, 8], titles: ["well_digger"], achievements: ["online_full_week"],
        missions: [{ mission: "large", progress: 2, done: true }, { mission: "outlasted", progress: 12, done: true }],
      },
    };
  }
  onMatch(listener: (link: GameLink, match: MatchInfo) => void): () => void { this.#matches.add(listener); return () => this.#matches.delete(listener); }
  async spectate(): Promise<void> { await this.startMatch(); }
  /** Friends come at once where a castle looks for a second ruler. */
  async invite(friend: string): Promise<void> { this.#seats((seat) => (seat.shared && !seat.shared.partner ? { ...seat, shared: { ...seat.shared, partner: this.#person(friend, 1) } } : seat)); }
  async answerInvitation(invitation: Invitation, accept: boolean): Promise<void> { this.invitations.value = this.invitations.peek().filter((one) => one !== invitation); if (accept) await this.joinRoom(invitation.code); }
  async votePause(pause: boolean): Promise<void> { const state = this.matchState.peek(); if (state) this.matchState.value = state.votes.length ? { ...state, paused: pause, votes: [] } : { ...state, votes: [0] }; }
  async replay(): Promise<Recording> { throw new OnlineError("version_mismatch"); }
  #saves: CloudSaveRow[] = [];
  #files = new Map<string, Uint8Array<ArrayBuffer>>();
  async cloudSaves(): Promise<readonly CloudSaveRow[]> { return this.#saves; }
  async keepSave(file: Uint8Array<ArrayBuffer>, details: CloudSaveRow["details"]): Promise<void> { this.#files.set(details.name, file); this.#saves = [{ slot: details.name, details }, ...this.#saves]; }
  async fetchSave(slot: string): Promise<Uint8Array<ArrayBuffer>> { return this.#files.get(slot)!; }
  async removeCloudSave(slot: string): Promise<void> { this.#saves = this.#saves.filter((save) => save.slot !== slot); }
  async withdrawMap(): Promise<void> { /* There is none of this player. */ }
  async maps(): ReturnType<OnlineApi["maps"]> { return [{ id: "s1", name: "Twin Springs", description: "Two wells, one winner", author: "Nura", size: 128, downloads: 41 }]; }
  async downloadMap(): Promise<Uint8Array<ArrayBuffer>> { throw new OnlineError("unknown"); }
  async shareMap(): Promise<void> { /* Nobody is there to see it. */ }
  #castles: { castle: CastleSummary; plan: Castle }[] = [];
  async castles(show: keyof typeof CASTLES): Promise<readonly CastleSummary[]> { return CASTLES[show]; }
  async castle(code: string): Promise<CastlePage> {
    const own = this.#castles.find((one) => one.castle.code === code);
    const found = own?.castle ?? Object.values(CASTLES).flat().find((one) => one.code === code);
    if (!found) throw new OnlineError("castle_gone");
    const { land, buildings, men } = own?.plan ?? LORD_CASTLES[found.land % LORD_CASTLES.length]!;
    const attack = (id: string, player: string, fell: boolean, side: number): CastleAttack => ({ id, player, fell, ticks: fell ? 6720 : 12_000, men: 96, lost: fell ? 41 : 96, side, at: Date.UTC(2026, 11, 30, 18, 20) });
    return {
      castle: found, mine: !!own, plan: { land, buildings: buildings.map(([...one]) => one), men: own ? men.map(([...one]) => one) : [] },
      trial: ATTACKS.map(({ army, side }, i) => ({ army, side, fell: i % 5 === 0, ticks: i % 5 === 0 ? 6720 + i * 300 : 12_000 })),
      breakers: found.breaks ? [attack("a1", "Qamar", true, 1)] : [], attacks: own ? [attack("a2", "Ibex", false, 0), attack("a1", "Qamar", true, 1)] : [],
    };
  }
  async myCastles(): Promise<readonly CastleSummary[]> { return this.#castles.map((one) => one.castle); }
  async publishCastle(name: string, plan: Castle): Promise<CastlePage> {
    const code = `MINE${this.#castles.length + 10}`;
    this.#castles = [{ castle: castle(code, name, plan.land, { owner: { id: "me", name: this.#name }, attempts: 2, breaks: 1, held: 1 }), plan }, ...this.#castles];
    return this.castle(code);
  }
  async withdrawCastle(code: string): Promise<void> { this.#castles = this.#castles.filter((one) => one.castle.code !== code); }
  async besiege(): Promise<void> { await this.startMatch(); }
  async reconnect(): Promise<void> { this.connection.value = "online"; this.reconnectSeconds.value = undefined; }

  async sendChat(text: string, allies = false): Promise<void> { this.chat.value = [...this.chat.peek(), { id: crypto.randomUUID(), from: this.#name, author: "me", text, at: Date.now(), ...(allies ? { allies } : {}) }]; }
  async friends(): Promise<readonly Friend[]> { return this.#friends; }
  async addFriend(name: string): Promise<void> { this.#friends = [...this.#friends, { id: name, name, status: "offline", pending: "outgoing" }]; }
  async answerFriend(id: string, accept: boolean): Promise<void> { this.#friends = this.#friends.flatMap(({ pending, ...friend }) => (friend.id !== id ? [pending ? { ...friend, pending } : friend] : accept ? [friend] : [])); }
  async removeFriend(id: string): Promise<void> { this.#friends = this.#friends.filter((friend) => friend.id !== id); }
  async block(id: string, blocked: boolean): Promise<void> {
    await this.removeFriend(id);
    if (blocked) this.#friends = [...this.#friends, { id, name: id, status: "offline", blocked: true }];
    this.friendsChanged.value++;
  }
  async report(name: string, reason: Report["reason"], details: string): Promise<void> { this.#reports = [...this.#reports, { id: crypto.randomUUID(), by: this.#name, user: name, name, reason, details, chat: [], at: Date.now() }]; }
  async reports(): Promise<readonly Report[]> { return this.#reports; }
  async dismissReport(id: string): Promise<void> { this.#reports = this.#reports.filter((report) => report.id !== id); }
  async sanction({ report }: Sanction): Promise<void> { if (report) await this.dismissReport(report); }
  #reports: Report[] = [{ id: "r", by: "Nura", user: "Tarek_77", name: "Tarek_77", reason: "abuse", details: "All evening long.", chat: ["you play like a camel", "a slow one"], at: Date.UTC(2026, 11, 29, 21, 14) }];
  async leaderboard(mode: Mode): ReturnType<OnlineApi["leaderboard"]> {
    const people = mode === "1v1" ? PEOPLE : [...PEOPLE].reverse();
    return { season: 3, ends: Date.UTC(2027, 1, 20), entries: people.map(({ name, look, portrait }, i) => ({ rank: i + 1, id: name, name, avatar: portrait, look, rating: 2012 - i * 151, games: 122 - i * 7, victories: 92 - i * 11 })) };
  }
  async player(id: string): Promise<PlayerPage> {
    const me = this.account.peek();
    const person = id === "me" && me ? me : PEOPLE.find(({ name }) => name === id)!;
    const experience = id === "me" ? me!.experience : 61_000;
    const fresh = experience === 0;
    return {
      profile: { id, name: person.name, guest: false, password: false, moderator: false, email: null, avatar: person.portrait, look: person.look, experience, created: Date.UTC(2026, 9, 1) },
      statistics: fresh ? { matches: 0, victories: 0, defeats: 0, draws: 0, kills: 0, losses: 0, buildings_lost: 0, seconds_played: 0 } : { matches: 48, victories: 19, defeats: 28, draws: 1, kills: 4210, losses: 3877, buildings_lost: 512, seconds_played: 98_000 },
      ratings: fresh ? [] : [{ mode: "1v1", rating: 1534, deviation: 74, games: 31, victories: 17, rank: 212 }, { mode: "ffa", rating: 1496, deviation: 160, games: 3, victories: 0, rank: null }],
      achievements: fresh ? [] : [{ id: "single_mission", at: Date.UTC(2026, 9, 2) }, { id: "online_first_victory", at: Date.UTC(2026, 10, 3) }, { id: "online_ranked_debut", at: Date.UTC(2026, 10, 9) }],
      peak: fresh ? null : 1571, full_weeks: fresh ? 0 : 2,
    };
  }
  async week(): ReturnType<OnlineApi["week"]> { return { missions: [{ mission: "large", progress: 1, done: false }, { mission: "outlasted", progress: 7, done: false }, { mission: "victories", progress: 2, done: true }], renews: Date.now() + 75 * 3_600_000 }; }
  async dress({ portrait, ...look }: Parameters<OnlineApi["dress"]>[0]): Promise<void> {
    const me = this.account.peek();
    if (me) this.#change({ portrait: portrait ?? me.portrait, look: { ...me.look, ...look } });
  }
  async history(): ReturnType<OnlineApi["history"]> {
    return [0, 1, 2].map((i) => {
      const crowd = i === 1;
      return {
        id: `m${i}`, playedAt: Date.UTC(2026, 10, 12 + i, 18, 20), map: i, mode: crowd ? "free_for_all" as const : "duel" as const, seconds: 1500 + i * 420, won: !crowd, place: crowd ? 4 : 1, sides: crowd ? 6 : 2, experience: 610,
        ratingChange: i === 2 ? undefined : crowd ? -4 : 17, opponents: (crowd ? PEOPLE : [PEOPLE[i]!]).map(({ name }) => ({ id: name, name })), hasReplay: false,
      };
    });
  }

  #change(changes: Partial<Account>): void { const me = this.account.peek(); if (me) this.account.value = { ...me, ...changes }; }
  #welcome(name: string, guest: boolean, experience: number): void { this.account.value = { id: "me", name, guest, password: !guest, moderator: name === "Moderator", portrait: 0, look: experience ? LOOK : { banner: 0, title: "" }, experience }; }
  get #name(): string { return this.account.peek()?.name ?? "Guest"; }
  #enter(summary: RoomSummary & RoomSettings, hostId: string): void {
    const names = hostId === "me" ? [this.#name] : [...["Nura", "سالم", "Ibex"].slice(0, summary.players - 1), this.#name];
    this.room.value = {
      ...summary, code: "K7QX4M", seed: "481516", hostId,
      seatList: Array.from({ length: summary.seats }, (_, seat) => ({ seat, team: summary.mode === "teams" ? seat % 2 : seat, ...(names[seat] ? { player: this.#person(names[seat], seat, hostId) } : {}) })),
    };
    this.chat.value = [{ id: "1", from: "", text: `${this.#name} → ${summary.name}`, at: Date.now(), system: true }];
  }
  /** Everybody but this player is always ready, and so is a host. */
  #person(name: string, seat: number, hostId?: string): RoomPlayer {
    const id = name === this.#name ? "me" : name;
    return { id, name, look: PEOPLE.find((one) => one.name === name)?.look ?? LOOK, rating: 1240 + seat * 31, latency: 38 + seat * 17, ready: id !== "me" || hostId === "me" };
  }
  #seats(change: (seat: Room["seatList"][number]) => Room["seatList"][number]): void { const room = this.room.peek(); if (room) this.room.value = { ...room, seatList: room.seatList.map(change) }; }
}
