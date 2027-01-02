import type { GameLink, Pick } from "../game/contract";
import { BUILDINGS, UNITS } from "../generated/data";
import { Command, Reject, SpyAction, type Diplomacy, type Fate, type SpyTask } from "../generated/interface";
import { FULL, type MatchModel } from "./model";

type Ids = Iterable<number>;
const words = (command: number, a = 0, b = 0, c = 0, d = 0, ids: Ids = []): number[] => {
  const list = [...ids];
  return [command, a, b, c, d, list.length, ...list];
};
/** Order flags of the movement commands. */
export const QUEUE = 1;
export const ON_WALLS = 2;
const packed = (x: number, y: number): number => x | (y << 16);

/** Command words, as specified in docs/SIMULATION_DESIGN.md. */
export const commands = {
  move: (ids: Ids, x: number, y: number, formation: number, flags = 0) => words(Command.move, x, y, formation, flags, ids),
  attackMove: (ids: Ids, x: number, y: number, formation: number, flags = 0) => words(Command.attackMove, x, y, formation, flags, ids),
  patrol: (ids: Ids, x: number, y: number, formation: number, flags = 0) => words(Command.patrol, x, y, formation, flags, ids),
  attackUnit: (ids: Ids, unit: number, flags = 0) => words(Command.attackUnit, unit, 0, 0, flags, ids),
  attackBuilding: (ids: Ids, building: number, flags = 0) => words(Command.attackBuilding, building, 0, 0, flags, ids),
  follow: (ids: Ids, unit: number, flags = 0) => words(Command.follow, unit, 0, 0, flags, ids),
  guard: (ids: Ids, building: number, flags = 0) => words(Command.guard, building, 0, 0, flags, ids),
  hold: (ids: Ids) => words(Command.hold, 0, 0, 0, 0, ids),
  stop: (ids: Ids) => words(Command.stop, 0, 0, 0, 0, ids),
  retreat: (ids: Ids) => words(Command.retreat, 0, 0, 0, 0, ids),
  torches: (ids: Ids, lit: boolean) => words(Command.torches, lit ? 1 : 0, 0, 0, 0, ids),
  setFormation: (ids: Ids, formation: number) => words(Command.setFormation, formation, 0, 0, 0, ids),
  build: (kind: number, x: number, y: number, rotation: number) => words(Command.build, kind, x, y, rotation),
  buildLine: (kind: number, x0: number, y0: number, x1: number, y1: number) => words(Command.buildLine, kind, packed(x0, y0), packed(x1, y1)),
  demolish: (building: number) => words(Command.demolish, building),
  repair: (building: number, ids: Ids = []) => words(Command.repair, building, 0, 0, 0, ids),
  toggleGate: (building: number) => words(Command.toggleGate, building),
  pourOil: (building: number) => words(Command.pourOil, building),
  upgrade: (building: number) => words(Command.upgrade, building),
  recruit: (building: number, unit: number, count: number) => words(Command.recruit, building, unit, count),
  cancelRecruit: (building: number) => words(Command.cancelRecruit, building),
  setRally: (building: number, x: number, y: number) => words(Command.setRally, building, x, y),
  setProduct: (building: number, good: number) => words(Command.setProduct, building, good),
  setPaused: (building: number, paused: boolean) => words(Command.setPaused, building, paused ? 1 : 0),
  setTax: (level: number) => words(Command.setTax, level),
  setRation: (level: number) => words(Command.setRation, level),
  trade: (good: number, amount: number) => words(Command.trade, good, amount),
  diplomacy: (player: number, action: Diplomacy, gold = 0) => words(Command.diplomacy, player, action, gold),
  research: (technology: number) => words(Command.research, technology),
  surrender: () => words(Command.surrender),
  sendSpy: (player: number, task: SpyTask) => words(Command.spy, SpyAction.send, player, task),
  /** Lets the spy at the gate act as soon as it is dark, or holds them back. */
  signSpy: (player: number, now: boolean) => words(Command.spy, SpyAction.sign, player, now ? 1 : 0),
  recallSpy: (player: number) => words(Command.spy, SpyAction.recall, player),
  judgeSpy: (player: number, fate: Fate) => words(Command.spy, SpyAction.judge, player, fate),
  seize: (unit: number) => words(Command.spy, SpyAction.seize, unit),
  setWatch: (on: boolean) => words(Command.spy, SpyAction.watch, on ? 1 : 0),
};

export interface SmartOrder { words: number[]; mark: "move" | "attack" }

/** What a plain right click means for the current selection. Undefined when it means nothing. */
export function smartOrder(model: MatchModel, pick: Pick, formation: number, queue: boolean): SmartOrder | undefined {
  const { units, building } = model.selection.peek();
  const flags = queue ? QUEUE : 0;
  if (!units.size) {
    const own = building === undefined ? undefined : model.building(building);
    return own && own.owner === model.viewer && BUILDINGS[own.kind]!.trains && model.may(Command.setRally) ? { words: commands.setRally(own.id, pick.x, pick.y), mark: "move" } : undefined;
  }
  if (!model.may(Command.move)) return undefined;
  const ids = [...units];
  const targetUnit = pick.unit === undefined ? undefined : model.unit(pick.unit);
  if (targetUnit && !units.has(targetUnit.id)) {
    const relation = model.relationTo(targetUnit.owner);
    if (relation === "enemy") return { words: commands.attackUnit(ids, targetUnit.id, flags), mark: "attack" };
    if (relation !== "neutral") return { words: commands.follow(ids, targetUnit.id, flags), mark: "move" };
  }
  const target = pick.building === undefined ? undefined : model.building(pick.building);
  if (target) {
    const relation = model.relationTo(target.owner);
    if (relation === "enemy") return { words: commands.attackBuilding(ids, target.id, flags), mark: "attack" };
    if (relation === "own") {
      if (target.hp < FULL && ids.every((id) => UNITS[model.unit(id)?.kind ?? 0]!.repairs)) return { words: commands.repair(target.id, ids), mark: "move" };
      if (BUILDINGS[target.kind]!.top) return { words: commands.move(ids, pick.x, pick.y, formation, flags | ON_WALLS), mark: "move" };
    }
  }
  return { words: commands.move(ids, pick.x, pick.y, formation, flags), mark: "move" };
}

/** Sends commands and tells the player when the engine refuses one. */
export class Orders {
  constructor(private readonly link: GameLink, private readonly refused: (reason: Reject) => void) {}

  async send(command: readonly number[]): Promise<boolean> {
    const reason = await this.link.send(command);
    if (reason !== Reject.ok) this.refused(reason as Reject);
    return reason === Reject.ok;
  }
}
