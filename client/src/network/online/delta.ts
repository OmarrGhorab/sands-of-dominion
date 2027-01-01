/** Rebuilds views from differences. Mirrors `server/crates/protocol/src/delta.rs`; both are held to the same vectors. */
import { BuildingRecord, EventRecord, PlayerRecord, ProjectileRecord, TileRecord, UnitRecord, ViewHeaderRecord as Header } from "../../generated/interface";
import { Reader } from "./wire";

/** Whether the fields of a word are compared as one number or, because several share it, byte by byte. */
type Column = "number" | "packed";
const UNIT: readonly Column[] = ["number", "packed", "number", "number", "packed", "packed"];
const BUILDING: readonly Column[] = ["number", "packed", "packed", "packed", "packed"];
const PROJECTILE: readonly Column[] = ["number", "packed", "number", "number", "number", "number", "packed"];
const EVENT: readonly Column[] = ["number", "packed", "number", "number", "number"];
const TILE: readonly Column[] = ["number", "packed"];

interface Section { start: number; count: number }
interface Layout { units: Section; buildings: Section; projectiles: Section; events: Section; tiles: Section; fog: Section; players: Section; words: number }

function layoutOf(view: Int32Array): Layout {
  let end: number = Header.words;
  const section = (count: number, words: number): Section => {
    const made = { start: end, count };
    end += count * words;
    return made;
  };
  // Evaluated in this order, which is the order of the sections.
  return {
    units: section(Header.units(view, 0), UnitRecord.words),
    buildings: section(Header.buildings(view, 0), BuildingRecord.words),
    projectiles: section(Header.projectiles(view, 0), ProjectileRecord.words),
    events: section(Header.events(view, 0), EventRecord.words),
    tiles: section(Header.tiles(view, 0), TileRecord.words),
    fog: section(Header.fogWords(view, 0), 1),
    players: section(Header.players(view, 0), PlayerRecord.words),
    words: end,
  };
}

/** `base` is the previous view, or undefined for a full one. */
export function applyDelta(base: Int32Array | undefined, payload: Uint8Array): Int32Array<ArrayBuffer> {
  const input = new Reader(payload);
  const old = base ?? new Int32Array(Header.words);
  const header = new Int32Array(Header.words);
  for (let i = 0; i < header.length; i++) header[i] = old[i]! + input.signed();
  const from = layoutOf(old);
  const to = layoutOf(header);
  const next = new Int32Array(to.words);
  next.set(header);
  keyed(input, UNIT, old, from.units, next, to.units);
  keyed(input, BUILDING, old, from.buildings, next, to.buildings);
  keyed(input, PROJECTILE, old, from.projectiles, next, to.projectiles);
  const tick = Header.tick(header, 0);
  columns(input, EVENT, next, to.events, undefined, () => tick);
  columns(input, TILE, next, to.tiles, undefined, following);
  words(input, "packed", old, from.fog, next, to.fog, 1);
  words(input, "number", old, from.players, next, to.players, PlayerRecord.words);
  return next;
}

/** New ids and tile indices usually count up by one. */
const following = (previous: number | undefined): number => (previous === undefined ? 0 : (previous + 1) | 0);

/** Units, buildings and projectiles: runs of new records and of records that continue one from the base. */
function keyed(input: Reader, kinds: readonly Column[], old: Int32Array, from: Section, next: Int32Array, to: Section): void {
  const width = kinds.length;
  const known = new Uint8Array(to.count);
  let cursor = 0;
  for (let at = 0; at < to.count;) {
    const run = input.unsigned();
    const length = run >>> 1;
    if (length === 0 || length > to.count - at) throw new RangeError("Invalid run");
    if (!(run & 1)) {
      cursor += input.signed();
      if (cursor < 0 || cursor + length > from.count) throw new RangeError("Reference outside the base view");
      const start = from.start + cursor * width;
      next.set(old.subarray(start, start + length * width), to.start + at * width);
      known.fill(1, at, at + length);
      cursor += length;
    }
    at += length;
  }
  columns(input, kinds, next, to, known, following);
}

/**
 * A mask for each record, then the differences column by column. Records marked in `known` are already filled from the
 * base. The others start at zero with a predicted id.
 */
function columns(input: Reader, kinds: readonly Column[], next: Int32Array, { start, count }: Section, known: Uint8Array | undefined, predict: (previous: number | undefined) => number): void {
  const width = kinds.length;
  const masks = input.take(count);
  let previous: number | undefined;
  for (let i = 0; i < count; i++) {
    const at = start + i * width;
    if (!known?.[i]) next[at] = predict(previous);
    if (masks[i]! & 1) next[at]! += input.signed();
    previous = next[at]!;
  }
  for (let column = 1; column < width; column++) {
    const bit = 1 << column;
    if (kinds[column] === "number") {
      for (let i = 0; i < count; i++) if (masks[i]! & bit) next[start + i * width + column]! += input.signed();
    } else {
      for (let shift = 0; shift < 32; shift += 8) {
        for (let i = 0; i < count; i++) if (masks[i]! & bit) next[start + i * width + column]! ^= input.byte() << shift;
      }
    }
  }
}

/** Fog and players: alternating runs of unchanged and changed words. */
function words(input: Reader, kind: Column, old: Int32Array, from: Section, next: Int32Array, to: Section, width: number): void {
  const end = to.start + to.count * width;
  next.set(old.subarray(from.start, from.start + Math.min(from.count, to.count) * width), to.start);
  for (let at = to.start; at < end;) {
    const same = input.unsigned();
    const changed = input.unsigned();
    if (same + changed === 0 || same + changed > end - at) throw new RangeError("Invalid run");
    at += same;
    for (const stop = at + changed; at < stop; at++) {
      if (kind === "number") next[at]! += input.signed();
      else next[at]! ^= input.byte() | (input.byte() << 8) | (input.byte() << 16) | (input.byte() << 24);
    }
  }
}
