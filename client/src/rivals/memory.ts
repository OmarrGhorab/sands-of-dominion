import { NOMADS, PERSONALITIES, type PersonalityKey } from "../generated/data.ts";
import { Controller, Deed, MemoryRecord } from "../generated/interface.ts";

/**
 * What each ruler remembers of the person at this screen: the engine's `Memory` word, as it stood at the end of their last
 * match. The engine makes these words and reads them. Here they are only kept, compared and described.
 */
export type Memories = Readonly<Partial<Record<PersonalityKey, number>>>;

/** In the word, this regard is indifference. Below it is a grudge, above it friendship. */
const INDIFFERENT = 101;
/** Somebody who leaves this soon has done nothing worth remembering. */
const FIRST_SECONDS = 60;

export type Feeling = "hatred" | "grudge" | "calm" | "respect" | "trust";
export type DeedKey = Exclude<keyof typeof Deed, "none">;
const DEEDS = Object.keys(Deed) as (keyof typeof Deed)[];

const read = (word: number) => {
  const words = Int32Array.of(word);
  return { regard: MemoryRecord.regard(words, 0) - INDIFFERENT, deed: MemoryRecord.deed(words, 0), falls: MemoryRecord.falls(words, 0), triumphs: MemoryRecord.triumphs(words, 0) };
};

/** From -100, a sworn enemy, to 100, a friend. */
export const regardOf = (word: number): number => (word ? read(word).regard : 0);
/** From 0 to 100: how much a ruler wants revenge. */
export const grudgeOf = (word: number): number => Math.max(0, -regardOf(word));

export function feelingOf(word: number): Feeling {
  const regard = regardOf(word);
  return regard <= -60 ? "hatred" : regard <= -25 ? "grudge" : regard < 25 ? "calm" : regard < 60 ? "respect" : "trust";
}
/** What the ruler remembers best, and how often each of the two brought the other down. */
export function historyOf(word: number): { deed: DeedKey | undefined; falls: number; triumphs: number } {
  const { deed, falls, triumphs } = read(word);
  const key = DEEDS[deed];
  return { deed: key === "none" ? undefined : key, falls, triumphs };
}
/** Whether there is anything to tell about the past with this ruler. */
export const hasHistory = (word: number): boolean => word !== 0 && (Math.abs(regardOf(word)) >= 10 || historyOf(word).deed !== undefined);

interface Ruler { controller: number; personality: number; memory: number }

/** The memories after a match. Of two rulers with the same name the one who feels more strongly is remembered. */
export function remember(before: Memories, rulers: readonly Ruler[], seconds: number): Memories {
  if (seconds < FIRST_SECONDS) return before;
  const after: Partial<Record<PersonalityKey, number>> = {};
  for (const { controller, personality, memory } of rulers) {
    if (controller !== Controller.computer || !memory) continue;
    const key = PERSONALITIES[personality]!;
    const known = after[key];
    if (known === undefined || Math.abs(regardOf(memory)) > Math.abs(regardOf(known))) after[key] = memory;
  }
  for (const key of Object.keys(after) as PersonalityKey[]) after[key] = withCounts(after[key]!, before[key] ?? 0);
  const all = { ...before, ...after };
  return JSON.stringify(all) === JSON.stringify(before) ? before : all;
}
/** An old save knows nothing of the matches since. What was counted stays counted. */
function withCounts(word: number, before: number): number {
  const [now, then] = [read(word), read(before)];
  return (word & 0xffff) | (Math.max(now.falls, then.falls) << 16) | (Math.max(now.triumphs, then.triumphs) << 24);
}

/** The words that follow the players in the config of a match with grudges, one for each of its seats. */
export const memoryWords = (memories: Memories, personalities: readonly (number | undefined)[]): number[] =>
  personalities.map((personality) => { const key = personality === undefined ? undefined : PERSONALITIES[personality]; return key && !NOMADS.includes(key) ? memories[key] ?? 0 : 0; });
