import type { Recording } from "../simulation/protocol";
import type { Moment } from "./moments";

export type Request =
  /** Watches the whole match for one player's best moments. */
  | { kind: "scan"; recording: Recording; player: number }
  /** Plays a part of it again, with everything in sight. World ticks. */
  | { kind: "reel"; from: number; to: number };

export type Reply =
  /** How much of the match has been watched, from 0 to 1. */
  | { kind: "watched"; share: number }
  | { kind: "moments"; moments: Moment[] }
  | { kind: "reel"; views: Int32Array<ArrayBuffer>[] }
  | { kind: "failed"; message: string };
