import { effect, signal } from "@preact/signals";
import { BUILDINGS, UNITS } from "../../generated/data";
import { Anim, EventKind, SpyNews, UNITS_PER_TILE } from "../../generated/interface";
import { centerOf, type GameEvent, type MatchModel } from "../../input/model";
import type { MapMark } from "../components";

type Look = Pick<MapMark, "icon" | "tone" | "alarm" | "title">;

/** Fights and fires closer together than this are one. */
const NEAR = 16 * UNITS_PER_TILE;
/** How long a fight or fire stays on the map after the last sign of it. Fights pause between blows. */
const LINGER_MS = 5000;
/** How long the rest is worth showing. */
const EVENT_MS = 9000;
/** What somebody asks for waits until the other one has a hand free. */
const CALL_MS = 15_000;

// A mark on the map is too small for a picture, so these are all signs.
const FIGHT: Look = { icon: "command.attack", tone: "danger", alarm: true, title: "event.battle" };
const FIRE: Look = { icon: "fire", tone: "danger", alarm: true, title: "event.fire" };
const EVENTS: Partial<Record<number, Look>> = {
  [EventKind.wallBreached]: { icon: "alarm", tone: "danger", alarm: true, title: "event.wallBreached" },
  [EventKind.buildingDestroyed]: { icon: "skull", tone: "danger", alarm: false, title: "event.buildingLost" },
  [EventKind.villageCaptured]: { icon: "command.rally", tone: "good", alarm: false, title: "event.village" },
  [EventKind.raid]: { icon: "warning", tone: "warning", alarm: true, title: "event.raid.info" },
  [EventKind.caravanArrived]: { icon: "coin", tone: "good", alarm: false, title: "event.caravan" },
  [EventKind.buildingCompleted]: { icon: "check", tone: "good", alarm: false, title: "event.buildingDone" },
};

/** What a spy did that the whole castle notices. The rest is only between spies and those who hire them. */
const SPY_EVENTS: Partial<Record<number, Look>> = {
  [SpyNews.stranger]: { icon: "warning", tone: "warning", alarm: false, title: "event.spy.stranger" },
  [SpyNews.betrayed]: { icon: "alarm", tone: "danger", alarm: true, title: "event.spy.betrayed" },
  [SpyNews.opened]: { icon: "command.rally", tone: "good", alarm: true, title: "event.spy.opened" },
  [SpyNews.poisoned]: { icon: "skull", tone: "danger", alarm: true, title: "event.spy.poisoned" },
};

interface Happening extends MapMark { kind: number | "fight" | "fire" | "call"; until: number }

/**
 * What goes on in the world at this moment, gathered into few places for the map: fights and fires as long as they can be
 * seen, and for a few seconds what the engine has told. It only reads the view, so nobody learns more here than in the world.
 */
export class Happenings {
  readonly list = signal<readonly MapMark[]>([]);
  #all: Happening[] = [];
  #nextId = 1;
  readonly #stops: (() => void)[];

  constructor(private readonly model: MatchModel, private readonly now: () => number = () => performance.now()) {
    this.#stops = [model.onEvents((events) => events.forEach((event) => this.#receive(event))), effect(() => { void model.frame.value; this.#look(); })];
  }
  dispose(): void {
    for (const stop of this.#stops) stop();
  }

  /** A place the other ruler of this castle speaks of. Only the last one counts. */
  point(place: { x: number; y: number }, look: Look): void {
    this.#all = this.#all.filter(({ kind }) => kind !== "call");
    this.#mark("call", place, look, CALL_MS);
  }

  #receive(event: GameEvent): void {
    const { model } = this;
    if (!event.x && !event.y) return;
    const mine = event.player === model.viewer || model.spectating;
    // Blows that nobody sees being struck, such as shots from behind a hill.
    if (event.kind === EventKind.underAttack) { if (mine) this.#mark("fight", event, FIGHT, LINGER_MS * 2); return; }
    const look = event.kind === EventKind.spy ? SPY_EVENTS[event.b] : EVENTS[event.kind];
    if (!look || (!mine && event.kind !== EventKind.raid) || (event.kind === EventKind.buildingCompleted && BUILDINGS[event.a]?.drag)) return;
    this.#mark(event.kind, event, look, EVENT_MS);
  }

  #look(): void {
    const { model } = this;
    for (const unit of model.units((kind) => UNITS[kind]!.class !== "civilian")) {
      if (unit.anim !== Anim.attack && unit.anim !== Anim.shoot) continue;
      const relation = model.relationTo(unit.owner);
      const ours = !model.spectating && relation !== "neutral";
      this.#mark("fight", unit, ours ? FIGHT : { ...FIGHT, tone: "info", alarm: false }, LINGER_MS);
    }
    for (const building of model.buildings(() => true)) {
      if (!building.fire) continue;
      this.#mark("fire", centerOf(building, BUILDINGS[building.kind]!.size), building.owner === model.viewer ? FIRE : { ...FIRE, tone: "warning", alarm: false }, LINGER_MS);
    }
    const now = this.now();
    this.#all = this.#all.filter((one) => one.until > now);
    if (this.#all.length || this.list.value.length) this.list.value = this.#all.map(({ id, x, y, icon, tone, alarm, title }) => ({ id, x, y, icon, tone, alarm, title }));
  }

  /** Joins what is already marked nearby, which drifts along with the fight, or starts a new mark. */
  #mark(kind: Happening["kind"], { x, y }: { x: number; y: number }, look: Look, life: number): void {
    const until = this.now() + life;
    const near = this.#all.find((one) => one.kind === kind && Math.hypot(one.x - x, one.y - y) < NEAR);
    if (!near) { this.#all.push({ id: this.#nextId++, kind, x, y, until, ...look }); return; }
    near.x += (x - near.x) * 0.02;
    near.y += (y - near.y) * 0.02;
    near.until = Math.max(near.until, until);
    if (look.alarm && !near.alarm) Object.assign(near, look);
  }
}

/**
 * Where a place on the ground is on screen, from 0 to 1 across and down. `corners` are the ground corners of the screen,
 * clockwise from the top left. The camera's projection is parallel, so two of its edges say it all.
 */
export function onScreen(corners: readonly { x: number; y: number }[], { x, y }: { x: number; y: number }): { x: number; y: number } {
  const [from, right, , down] = corners as readonly [{ x: number; y: number }, { x: number; y: number }, unknown, { x: number; y: number }];
  const [ax, ay, bx, by, px, py] = [right.x - from.x, right.y - from.y, down.x - from.x, down.y - from.y, x - from.x, y - from.y];
  const area = ax * by - ay * bx;
  return { x: (px * by - py * bx) / area, y: (ax * py - ay * px) / area };
}
