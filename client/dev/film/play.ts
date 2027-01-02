import { edit, Edit } from "../../src/game/edit";
import type { GameLink } from "../../src/game/contract";
import { records, View } from "../../src/game/view";
import { BUILDINGS, UNITS, type BuildingKey, type UnitKey } from "../../src/generated/data";
import { BuildingRecord, Command, Controller, Formation, MapKind, UnitRecord } from "../../src/generated/interface";
import { Simulation } from "../../src/simulation/module";
import { Fixture } from "../fixture";
import wasm from "../../../build/sod.wasm?url";

const UNIT = 1024;
export const TICKS = 20;
const word = (x: number, y: number): number => x | (y << 16);

/** A scene played by the real rules: laid out with the commands of the map editor, then directed with those of a player. */
export class Play {
  private at = 0;
  /** The tick at which the scene opens. */
  private offset = 0;
  private whole = true;
  private readonly listeners = new Set<(view: View) => void>();
  private cues: { tick: number; act(): void }[] = [];

  /** `viewer` is whose eyes the scene is seen with: 255 sees everything and rules nobody. */
  private constructor(private readonly simulation: Simulation, readonly size: number, private readonly viewer: number) {}

  static async open(size = 128, { map = MapKind.plains as number, seed = 7, players = 2, mode = 0, viewer = 255 } = {}): Promise<Play> {
    // Everybody is a person, so that nobody acts unless the scene says so. The rivals are named after lords all the same.
    const seats = Array.from({ length: players }, (_, seat) => [Controller.human, seat, seat % 6, 2]).flat();
    return new Play(await Simulation.create(await (await fetch(wasm)).arrayBuffer(), [size, seed, 0, map, players, 400, 1, 1 | mode, ...seats]), size, viewer);
  }

  /** The castle of the fixture, tile by tile, without the buildings that `leave` names and without plants where it is `bare`. */
  static async castle({ leave, bare }: { leave?(key: BuildingKey, x: number, y: number): boolean; bare?(x: number, y: number): boolean } = {}): Promise<Play> {
    const model = new Fixture("settlement");
    const play = await Play.open(model.size);
    play.clear((x, y) => { const tile = y * model.size + x; const plants = bare?.(x, y) ? 0 : 1; return [model.terrain[tile]!, model.height[tile]!, model.feature[tile]! * plants, model.amount[tile]! * plants]; });
    for (const { kind, x, y, rotation } of model.buildings) if (!leave?.(BUILDINGS[kind]!.key, x, y)) play.build(BUILDINGS[kind]!.key, 0, x, y, rotation);
    return play;
  }

  /** Where each realm begins: the north-west tile of its keep. */
  keeps(): { owner: number; x: number; y: number }[] { return this.places("keep").sort((a, b) => a.owner - b.owner); }

  /** Empties one tile and paints it. */
  paint(x: number, y: number, terrain: number, height = 8, feature = 0, amount = 0): void {
    this.simulation.command(0, edit(Edit.erase, word(x, y)));
    this.simulation.command(0, edit(Edit.tile, word(x, y), terrain | (height << 8), feature | (amount << 8)));
  }

  /** The realm loses everything at once, as on a day of reckoning. */
  fell(owner: number): void { this.order(owner, [Command.surrender, 0, 0, 0, 0], []); }

  /** Takes away what the map came with and paints every tile: terrain, height, feature, amount. */
  clear(paint: (x: number, y: number) => readonly [terrain: number, height?: number, feature?: number, amount?: number]): void {
    for (let y = 0; y < this.size; y++) for (let x = 0; x < this.size; x++) {
      this.paint(x, y, ...paint(x, y));
    }
  }

  build(key: BuildingKey, owner: number, x: number, y: number, rotation = 0): void {
    const code = this.simulation.command(0, edit(Edit.building, BUILDINGS.findIndex((def) => def.key === key) | (owner << 8) | (rotation << 16), word(x, y)));
    if (code) console.warn(`No ${key} at ${x}, ${y}: ${code}`);
  }

  /** Puts people on the map, before `start` only. Returns their ids. */
  muster(owner: number, key: UnitKey, count: number, x: number, y: number): number[] {
    const before = new Set(this.everyone());
    for (let left = count; left > 0; left -= 100) this.simulation.command(0, edit(Edit.units, UNITS.findIndex((def) => def.key === key) | (owner << 8) | (Math.min(left, 100) << 16), word(x, y)));
    return this.everyone().filter((id) => !before.has(id));
  }

  stock(good: number, amount: number, owner = 0): void { this.simulation.command(0, edit(Edit.stock, good, amount, owner)); }

  start(): void { this.simulation.command(0, edit(Edit.play)); }

  /** Any order, in the words of `docs/SIMULATION_DESIGN.md`. */
  say(owner: number, words: number[]): void { this.order(owner, words, []); }

  /** To a place in tiles. */
  send(owner: number, who: readonly number[], x: number, y: number, { attack = false, formation = Formation.line as number, then = false, climb = false } = {}): void {
    this.order(owner, [attack ? Command.attackMove : Command.move, Math.round(x * UNIT), Math.round(y * UNIT), formation, (then ? 1 : 0) | (climb ? 2 : 0)], who);
  }
  storm(owner: number, who: readonly number[], x: number, y: number): void {
    const target = this.building(x, y);
    if (target !== undefined) this.order(owner, [Command.attackBuilding, target, 0, 0, 0], who);
  }
  hold(owner: number, who: readonly number[]): void { this.order(owner, [Command.hold, 0, 0, 0, 0], who); }
  gate(x: number, y: number): void { const gate = this.building(x, y); if (gate !== undefined) this.order(0, [Command.toggleGate, gate, 0, 0, 0], []); }

  run(seconds: number): void { this.advance(this.at + Math.round(seconds * TICKS)); this.offset = this.at; }

  /** Something to happen `seconds` after the scene opens. */
  cue(seconds: number, act: () => void): void { this.cues.push({ tick: this.offset + Math.round(seconds * TICKS), act }); this.cues.sort((a, b) => a.tick - b.tick); }

  view(tick: number): View {
    this.advance(this.offset + tick);
    const view = new View(this.simulation.view(this.viewer, this.whole));
    this.whole = false;
    return view;
  }

  /** The scene as a match that somebody plays, for the interface. `show` lets it go on. */
  link(): GameLink {
    return {
      onView: (listener) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; },
      send: (words) => Promise.resolve(this.simulation.command(this.viewer, words)),
      inspect: (building) => Promise.resolve(this.simulation.inspect(this.viewer, building)),
      checkBuild: (kind, x, y, rotation) => Promise.resolve(this.simulation.checkBuild(this.viewer, kind, x, y, rotation)),
      close: () => undefined,
    };
  }
  show(tick: number): void { const view = this.view(tick); for (const listener of this.listeners) listener(view); }

  /** Everybody of one realm, or those of one kind. */
  people(owner: number, key?: UnitKey): number[] {
    const { words, units } = this.peek();
    return [...records(units)].filter((at) => UnitRecord.owner(words, at) === owner && (!key || UNITS[UnitRecord.kind(words, at)]!.key === key)).map((at) => UnitRecord.id(words, at));
  }
  /** Tiles where buildings of a kind stand. */
  places(key: BuildingKey, owner?: number): { id: number; owner: number; x: number; y: number }[] {
    const { words, buildings } = this.peek();
    return [...records(buildings)].map((at) => ({ id: BuildingRecord.id(words, at), key: BUILDINGS[BuildingRecord.kind(words, at)]!.key, owner: BuildingRecord.owner(words, at), x: BuildingRecord.x(words, at), y: BuildingRecord.y(words, at) })).filter((one) => one.key === key && (owner === undefined || one.owner === owner));
  }

  private advance(tick: number): void {
    while (this.at < tick) {
      const cue = this.cues[0];
      if (cue && cue.tick <= this.at) { this.cues.shift(); cue.act(); continue; }
      const next = Math.min(tick, cue ? cue.tick : tick);
      this.simulation.step(next - this.at);
      this.at = next;
    }
  }
  private order(owner: number, words: number[], who: readonly number[]): void {
    const code = this.simulation.command(owner, [...words, who.length, ...who]);
    if (code) console.warn(`Order ${words.join(" ")} refused: ${code}`);
  }
  /** What somebody else sees, which without fog is everything. The camera's own view would lose the news that it reports only once. */
  private peek(): View { return new View(this.simulation.view(this.viewer === 0 ? 1 : 0, false)); }
  private everyone(): number[] {
    const view = this.peek();
    return [...records(view.units)].map((at) => UnitRecord.id(view.words, at));
  }
  private building(x: number, y: number): number | undefined {
    const { words, buildings } = this.peek();
    for (const at of records(buildings)) {
      const [w, h] = BUILDINGS[BuildingRecord.kind(words, at)]!.size;
      const [left, top] = [BuildingRecord.x(words, at), BuildingRecord.y(words, at)];
      if (x >= left && y >= top && x < left + w && y < top + h) return BuildingRecord.id(words, at);
    }
    console.warn(`Nothing stands at ${x}, ${y}`);
    return undefined;
  }
}
