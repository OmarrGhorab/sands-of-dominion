import { signal } from "@preact/signals";
import type { AudioEngine, Sound } from "../../audio/engine";
import { BUILDINGS } from "../../generated/data";
import { EventKind, Freed, NEUTRAL, TICKS_PER_SECOND, Way, type Reject } from "../../generated/interface";
import type { GameEvent, MatchModel, PlayerInfo } from "../../input/model";
import type { Localization, MessageKey } from "../../localization";
import type { ToastTone } from "../components/Toast";
import { buildingIcon, goodIcon, technologyIcon, type IconName } from "../icons";

export interface Notice {
  id: number;
  group: string;
  icon: IconName;
  tone: ToastTone;
  title: () => string;
  detail?: (() => string) | undefined;
  count: number;
  until: number;
  place?: { x: number; y: number } | undefined;
}

interface Rule {
  tone: ToastTone;
  title: MessageKey | ((event: GameEvent) => MessageKey);
  detail?: MessageKey;
  icon: IconName | ((event: GameEvent) => IconName);
  /** Values for `{name}` and friends. */
  params?: (event: GameEvent, text: Localization, name: (player: number) => string) => Record<string, string | number>;
  /** Worth jumping to with Space. */
  urgent?: boolean;
  /** Shown whichever player the event belongs to. */
  everyone?: boolean;
  sound?: Sound;
  skip?: (event: GameEvent) => boolean;
}

// In building and technology events `a` is the kind; in trade `a` is the good and `b` the amount; in diplomacy `a` is the other player.
// A claim to win without a siege has the way in `a` and the ticks left in `b`. It belongs to nobody when it has ended.
// When a ruler falls `a` is the one who broke the keep, or NEUTRAL, and `b` is set if the reckoning took the realm.
const building = (event: GameEvent, text: Localization): Record<string, string> => ({ name: BUILDINGS[event.a] ? text.building(event.a) : "" });
// A captured ruler is `player`, and `a` the captor. Of one who is free again `a` says how and `b` who held them.
const FREED: Record<number, MessageKey> = { [Freed.ransom]: "event.freed.ransom", [Freed.rescue]: "event.freed.rescue", [Freed.released]: "event.freed.released", [Freed.fall]: "event.freed.fall" };
const captured = (event: GameEvent, viewer: number): Rule => ({
  icon: "lock", everyone: true, params: (e, _, name) => ({ name: name(e.player), other: name(e.a) }),
  ...(event.player === viewer ? { tone: "danger", title: "event.taken.own", detail: "event.taken.own.info", urgent: true, sound: "bell" }
    : event.a === viewer ? { tone: "good", title: "event.taken.ours", detail: "event.taken.ours.info", sound: "horn" } : { tone: "info", title: "event.taken", sound: "notify" }),
});
const freed = (event: GameEvent, viewer: number): Rule => ({
  icon: "crown", everyone: true, params: (e, _, name) => ({ name: name(e.player), other: name(e.b) }), title: event.player === viewer ? "event.freed.own" : "event.freed",
  ...(event.player === viewer ? { tone: "good", detail: FREED[event.a]!, sound: "horn" } : event.b === viewer ? { tone: "info", detail: FREED[event.a]!, sound: event.a === Freed.ransom ? "coin" : "notify" } : { tone: "info" }),
});
const RULES: Partial<Record<number, Rule | ((event: GameEvent, viewer: number) => Rule)>> = {
  [EventKind.rulerCaptured]: captured,
  [EventKind.rulerFreed]: freed,
  [EventKind.rulerWounded]: { tone: "warning", title: "event.wounded", detail: "event.wounded.info", icon: "crown", urgent: true, sound: "warning" },
  [EventKind.rulerReturned]: { tone: "good", title: "event.returned", icon: "crown", sound: "horn" },
  [EventKind.underAttack]: { tone: "danger", title: "event.underAttack", detail: "event.jump", icon: "alarm", urgent: true, sound: "bell" },
  [EventKind.wallBreached]: { tone: "danger", title: "event.wallBreached", detail: "event.jump", icon: "alarm", urgent: true, sound: "bell" },
  [EventKind.fireStarted]: { tone: "danger", title: "event.fire", detail: "event.jump", icon: "fire", urgent: true, sound: "warning" },
  [EventKind.buildingDestroyed]: { tone: "danger", title: "event.buildingLost", detail: "event.jump", icon: (e) => (BUILDINGS[e.a] ? buildingIcon(e.a) : "warning"), params: building, urgent: true },
  [EventKind.buildingCompleted]: { tone: "good", title: "event.buildingDone", icon: (e) => (BUILDINGS[e.a] ? buildingIcon(e.a) : "check"), params: building, skip: (e) => BUILDINGS[e.a]?.drag === true },
  [EventKind.storageFull]: { tone: "warning", title: "event.storageFull", detail: "event.storageFull.info", icon: "storage", sound: "warning" },
  [EventKind.foodLow]: { tone: "warning", title: "event.foodLow", detail: "event.foodLow.info", icon: "food", sound: "warning" },
  [EventKind.waterLow]: { tone: "warning", title: "event.waterLow", detail: "event.waterLow.info", icon: "good.water", sound: "warning" },
  [EventKind.goldLow]: { tone: "warning", title: "event.goldLow", detail: "event.goldLow.info", icon: "good.gold", sound: "warning" },
  [EventKind.disease]: { tone: "warning", title: "event.disease", detail: "event.disease.info", icon: "unit.medic", sound: "warning" },
  [EventKind.villagerLeft]: { tone: "warning", title: "event.villagerLeft", detail: "event.villagerLeft.info", icon: "population" },
  [EventKind.tradeDone]: { tone: "good", title: "event.trade", icon: (e) => goodIcon(e.a), params: (e, text) => ({ name: text.good(e.a), count: Math.abs(e.b) }), sound: "coin" },
  [EventKind.caravanArrived]: { tone: "good", title: "event.caravan", icon: "unit.caravan", sound: "coin" },
  [EventKind.villageCaptured]: { tone: "good", title: "event.village", detail: "event.jump", icon: "objectives", urgent: true, sound: "notify" },
  [EventKind.researchDone]: { tone: "good", title: "event.research", icon: (e) => technologyIcon(e.a), params: (e, text) => ({ name: text.technology(e.a) }), sound: "notify" },
  [EventKind.raid]: { tone: "warning", title: "event.raid", detail: "event.raid.info", icon: "army", everyone: true, sound: "horn", params: (e) => ({ n: e.a, limit: e.b }) },
  [EventKind.diplomacyOffer]: { tone: "info", title: "event.offer", detail: "event.offer.info", icon: "diplomacy", sound: "notify" },
  [EventKind.diplomacyChanged]: { tone: "info", title: "event.relation", icon: "diplomacy", sound: "notify" },
  [EventKind.playerDefeated]: {
    tone: "info", title: (e) => (e.b ? "event.struck" : e.a === NEUTRAL ? "event.defeated" : "event.broken"), icon: "casualties", everyone: true, sound: "notify",
    params: (e, _, name) => ({ name: name(e.player), other: name(e.a) }),
  },
  [EventKind.reckoning]: { tone: "warning", title: "event.reckoning", detail: "event.reckoning.info", icon: "hourglass", everyone: true, sound: "bell" },
  [EventKind.claim]: {
    tone: "warning", icon: (e) => (e.a === Way.land ? "building.watchtower" : "good.gold"), everyone: true, sound: "bell",
    title: (e) => (e.a === Way.land ? (e.player === NEUTRAL ? "event.land.over" : "event.land") : e.player === NEUTRAL ? "event.riches.over" : "event.riches"),
    params: (e, text, name) => ({ name: name(e.player), time: text.duration(e.b / TICKS_PER_SECOND) }),
  },
  [EventKind.seasonChanged]: { tone: "info", title: "event.season", icon: "hourglass", params: (e, text) => ({ name: text.t((["season.spring", "season.summer", "season.autumn", "season.winter"] as const)[e.a & 3]!) }), everyone: true },
  [EventKind.nightfall]: { tone: "info", title: "event.nightfall", detail: "event.nightfall.info", icon: "moon", everyone: true, sound: "notify" },
  [EventKind.daybreak]: { tone: "info", title: "event.daybreak", icon: "sun", everyone: true, sound: "notify" },
  [EventKind.drought]: { tone: "warning", title: "event.drought", detail: "event.drought.info", icon: "good.water", everyone: true, sound: "warning" },
};

const LIFE_MS: Record<ToastTone, number> = { danger: 14_000, warning: 11_000, info: 8_000, good: 6_000 };
const SHOWN = 4;

/** Turns engine events into a short, grouped list. Repeats raise a counter instead of stacking up. */
export class Notices {
  readonly list = signal<readonly Notice[]>([]);
  #nextId = 1;
  #latest: { x: number; y: number } | undefined;
  readonly #stop: () => void;
  readonly #timer: number;

  constructor(private readonly model: MatchModel, private readonly text: Localization, private readonly audio: AudioEngine, private readonly nameOf: (player: PlayerInfo) => string) {
    this.#stop = model.onEvents((events) => events.forEach((event) => this.receive(event)));
    this.#timer = window.setInterval(() => this.#expire(), 500);
  }
  dispose(): void {
    this.#stop();
    clearInterval(this.#timer);
  }

  receive(event: GameEvent): void {
    const found = RULES[event.kind];
    const rule = typeof found === "function" ? found(event, this.model.viewer) : found;
    if (!rule || rule.skip?.(event) || (!rule.everyone && event.player !== this.model.viewer && !this.model.spectating)) return;
    const place = event.x || event.y ? { x: event.x, y: event.y } : undefined;
    if (rule.urgent && place) this.#latest = place;
    const name = (id: number): string => { const player = this.model.players().find((one) => one.id === id); return player ? this.nameOf(player) : ""; };
    const fresh = this.add({
      group: `${event.kind}:${rule.params ? `${event.a}:${event.player}` : ""}`, tone: rule.tone, place, icon: typeof rule.icon === "function" ? rule.icon(event) : rule.icon,
      title: () => this.text.t(typeof rule.title === "function" ? rule.title(event) : rule.title, rule.params?.(event, this.text, name)), detail: rule.detail && ((key) => () => this.text.t(key))(rule.detail),
    });
    if (fresh && rule.sound) this.audio.play(rule.sound);
  }
  refused(reason: Reject): void {
    this.audio.play("denied");
    this.add({ group: `reject:${reason}`, tone: "warning", icon: "missing", title: () => this.text.t(rejectKey(reason)) }, 3500);
  }
  /** Returns true for a new entry, false when it joined an existing one. */
  add(notice: Omit<Notice, "id" | "count" | "until">, life = LIFE_MS[notice.tone]): boolean {
    const until = performance.now() + life;
    const existing = this.list.peek().find((one) => one.group === notice.group);
    if (existing) {
      this.list.value = this.list.peek().map((one) => (one === existing ? { ...one, ...notice, count: one.count + 1, until } : one));
      return false;
    }
    this.list.value = [...this.list.peek(), { ...notice, id: this.#nextId++, count: 1, until }].slice(-SHOWN);
    return true;
  }
  dismiss(id: number): void { this.list.value = this.list.peek().filter((notice) => notice.id !== id); }
  /** Where the last urgent thing happened. */
  latest(): { x: number; y: number } | undefined { return this.#latest; }

  #expire(): void {
    const now = performance.now();
    const list = this.list.peek().filter((notice) => notice.until > now);
    if (list.length !== this.list.peek().length) this.list.value = list;
  }
}

const REJECT_KEYS: readonly MessageKey[] = [
  "reject.ok", "reject.unknown", "reject.notYours", "reject.noTarget", "reject.offMap", "reject.terrain", "reject.occupied", "reject.tooExpensive", "reject.limit", "reject.fertile", "reject.shore",
  "reject.resource", "reject.population", "reject.equipment", "reject.queue", "reject.notAvailable", "reject.underAttack", "reject.notConnected", "reject.defeated", "reject.building", "reject.done", "reject.office", "reject.yard", "reject.notReady",
];
export const rejectKey = (reason: Reject): MessageKey => REJECT_KEYS[reason] ?? "reject.unknown";
