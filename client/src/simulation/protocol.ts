/** A command as the match received it: tick, player, then the command words. */
export type Recorded = readonly [tick: number, player: number, ...words: number[]];

/** How a match begins. The same start and the same commands always give the same match. */
export type Start = {
  /** The world config words of docs/SIMULATION_DESIGN.md. */
  config: readonly number[];
  /** Edit commands that turn the empty map into a mission, ending with `play`. */
  setup?: readonly (readonly number[])[];
} | {
  save: Uint8Array;
  /** The same for a map from the editor: its goals, and `play`. */
  setup?: readonly (readonly number[])[];
};

/** Everything needed to watch a match again. */
export interface Recording { start: Start; commands: readonly Recorded[]; ticks: number }

/** How an attack on a castle went, or the `Reject` code with which the rules turned it down. */
export interface Verdict { refused: number; fell: boolean; ticks: number }

export type Request =
  /** Plays a match that nobody watches to its end, or for a number of ticks. For a worker without a match. */
  | { kind: "trial"; id: number; start: Start; ticks: number }
  | { kind: "start"; start: Start; viewer: number; replay?: Recording }
  | { kind: "send"; id: number; words: readonly number[] }
  | { kind: "inspect"; id: number; building: number }
  | { kind: "checkBuild"; id: number; building: number; x: number; y: number; rotation: number }
  | { kind: "save"; id: number }
  | { kind: "record"; id: number }
  | { kind: "pace"; speed: number; paused: boolean }
  /** Replays only: jumps to a tick. */
  | { kind: "seek"; tick: number };

export type Reply =
  | { kind: "view"; words: Int32Array<ArrayBuffer>; tickMs: number; bytes: number }
  | { kind: "answer"; id: number; value: unknown }
  | { kind: "failed"; message: string };
