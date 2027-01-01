import { LEVELS, RANKED, TIERS, type TierKey, type Unlock } from "../generated/progression";

/** How experience and ratings are read. The server decides what they are and what they open; this only shows it. */
export interface Level { level: number; /** Experience since this level began. */ into: number; /** Experience from this level to the next, or 0 at the top. */ needed: number }

export function levelOf(experience: number): Level {
  let into = experience;
  for (let level = 1; level < LEVELS.top; level++) {
    const needed = LEVELS.first + LEVELS.step * (level - 1);
    if (into < needed) return { level, into, needed };
    into -= needed;
  }
  return { level: LEVELS.top, into, needed: 0 };
}

export interface Rank { tier: TierKey; /** 3 is the lowest, 1 the highest. 0 for tiers without divisions. */ division: number; /** Counts through all tiers and divisions, to tell a promotion from a demotion. */ order: number }

export function rankOf(rating: number): Rank {
  const index = Math.max(0, TIERS.findLastIndex((tier) => rating >= tier.from));
  const { key, from, divisions } = TIERS[index]!;
  const below = TIERS.slice(0, index).reduce((sum, tier) => sum + tier.divisions, 0);
  if (divisions === 1) return { tier: key, division: 0, order: below };
  const width = ((TIERS[index + 1]?.from ?? from) - from) / divisions;
  const step = Math.max(0, Math.min(divisions - 1, Math.floor((rating - from) / width)));
  return { tier: key, division: divisions - step, order: below + step };
}

/** The rating says little before these matches, so until then there is no rank. */
export const isPlaced = (games: number): boolean => games >= RANKED.placement_matches;

export interface Merit { experience: number; fullWeeks: number; peak: number | undefined }

export const isOpen = (unlock: Unlock, { experience, fullWeeks, peak }: Merit): boolean =>
  (unlock.level === undefined || levelOf(experience).level >= unlock.level) && (unlock.weeks === undefined || fullWeeks >= unlock.weeks)
  && (unlock.tier === undefined || (peak !== undefined && peak >= TIERS.find(({ key }) => key === unlock.tier)!.from));
