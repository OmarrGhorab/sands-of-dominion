import type { MomentKind } from "./moments.ts";
import { DROP, type Pulse } from "./plan.ts";

/** A piece of `public/music`. Tempo and beats were measured in the recordings; a new take of a piece needs new numbers. */
interface Piece { track: string; /** Beats a minute. */ tempo: number; /** Seconds to the first beat. */ first: number; /** About where it gets loud, in seconds. */ breaks: readonly number[] }
const FIGHTS: readonly Piece[] = [
  { track: "battle-1", tempo: 137, first: 0.418, breaks: [54.75, 40.5, 25.75] },
  { track: "battle-2", tempo: 148, first: 0.023, breaks: [63, 50, 24.25] },
  { track: "battle-3", tempo: 111.2, first: 0.023, breaks: [25.5, 51.25] },
];
const LAST_STAND: Piece = { track: "tension-2", tempo: 88, first: 0.673, breaks: [25.5] };
const QUIET: Piece = { track: "peace-2", tempo: 93.4, first: 0.639, breaks: [19] };

export interface Score { track: string; /** Seconds into the piece at which the clip begins. */ from: number; pulse: Pulse }

/** The music for a moment, which comes on the beat at which the piece breaks loose. `turn` goes through the pieces and their loud places, so that two clips don't sound alike. */
export function scoreFor(kind: MomentKind, turn: number): Score {
  const piece = kind === "town" ? QUIET : kind === "fall" ? LAST_STAND : FIGHTS[turn % FIGHTS.length]!;
  const beat = 60 / piece.tempo;
  const wish = piece.breaks[Math.floor(turn / FIGHTS.length) % piece.breaks.length]!;
  const drop = piece.first + Math.round((wish - piece.first) / beat) * beat;
  return { track: piece.track, from: drop - DROP, pulse: { first: DROP % beat, beat } };
}
