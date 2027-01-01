import {
  ABI_VERSION, BuildingRecord, EventRecord, PlayerRecord, ProjectileRecord, TileRecord, UnitRecord, ViewHeaderRecord,
} from "../generated/interface.ts";

/** One section of a view: `count` records of `words` words, the first at `start`. */
export interface Section { readonly start: number; readonly count: number; readonly words: number }

/** One player's picture of the world. Read records with the generated readers, such as `UnitRecord.hp(view.words, at)`. */
export class View {
  readonly tick: number;
  readonly viewer: number;
  readonly size: number;
  readonly units: Section;
  readonly buildings: Section;
  readonly projectiles: Section;
  readonly events: Section;
  /** Every tile in the first view, afterwards only the tiles that changed. */
  readonly tiles: Section;
  /** Two-bit `Fog` values, 16 tiles per word. */
  readonly fog: Section;
  readonly players: Section;

  readonly words: Int32Array;

  constructor(words: Int32Array) {
    this.words = words;
    const h = ViewHeaderRecord;
    if (h.abi(words, 0) !== ABI_VERSION) throw new Error(`View ABI ${h.abi(words, 0)}, client expects ${ABI_VERSION}`);
    this.tick = h.tick(words, 0);
    this.viewer = h.viewer(words, 0);
    this.size = h.size(words, 0);
    let start: number = h.words;
    const section = (count: number, words: number): Section => {
      const made = { start, count, words };
      start += count * words;
      return made;
    };
    this.units = section(h.units(words, 0), UnitRecord.words);
    this.buildings = section(h.buildings(words, 0), BuildingRecord.words);
    this.projectiles = section(h.projectiles(words, 0), ProjectileRecord.words);
    this.events = section(h.events(words, 0), EventRecord.words);
    this.tiles = section(h.tiles(words, 0), TileRecord.words);
    this.fog = section(h.fogWords(words, 0), 1);
    this.players = section(h.players(words, 0), PlayerRecord.words);
    if (start !== words.length) throw new Error(`View has ${words.length} words, its header says ${start}`);
  }

  fogAt(tile: number): number {
    return (this.words[this.fog.start + (tile >> 4)]! >>> ((tile & 15) * 2)) & 3;
  }
}

/** Word offsets of every record in a section. */
export function* records(section: Section): Generator<number> {
  for (let i = 0; i < section.count; i++) yield section.start + i * section.words;
}
