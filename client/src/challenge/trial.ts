import { signal } from "@preact/signals";
import { Edit, edit } from "../game/edit.ts";
import { ARMIES, CHALLENGE, type ArmyKey } from "../generated/data.ts";
import { Controller, TICKS_PER_SECOND } from "../generated/interface.ts";
import { startWorker } from "../simulation/local.ts";
import type { Reply, Request, Start, Verdict } from "../simulation/protocol.ts";
import { armyEdits, castleEdits, challengeWords, readyArmy, type Army, type Castle } from "./castle.ts";

/** How long a castle has to stand. */
export const SIEGE_SECONDS = CHALLENGE.days * 60;
export const SIEGE_TICKS = SIEGE_SECONDS * TICKS_PER_SECOND;

/** The world of an attack, drawn up and begun. Without an attacker of flesh and blood a lord leads the army. */
export const siegeStart = (castle: Castle, army: Army, attacker: number = Controller.human): Start => ({ config: challengeWords(castle.land, attacker), setup: [...castleEdits(castle), ...armyEdits(army), edit(Edit.play)] });

export interface Attack { army: ArmyKey; side: number }
/** Every ready army from every side, in the order in which the table shows them. */
export const ATTACKS: readonly Attack[] = ARMIES.flatMap(({ key }) => [0, 1, 2, 3].map((side) => ({ army: key, side })));

/** What a trial needs from a worker. */
export interface Judge { ask(start: Start, ticks: number): Promise<Verdict>; close(): void }

function judge(): Judge {
  const worker = startWorker();
  let settle: { resolve: (verdict: Verdict) => void; reject: (error: Error) => void } | undefined;
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data.kind === "answer") settle?.resolve(data.value as Verdict);
    else if (data.kind === "failed") settle?.reject(new Error(data.message));
  };
  worker.onerror = (event) => { event.preventDefault(); settle?.reject(new Error(event.message)); };
  return {
    ask: (start, ticks) => new Promise((resolve, reject) => { settle = { resolve, reject }; worker.postMessage({ kind: "trial", id: 0, start, ticks } satisfies Request); }),
    close: () => worker.terminate(),
  };
}

/** Why the rules turn a castle down, or `Reject.ok`. */
export async function inspectCastle(castle: Castle, make: () => Judge = judge): Promise<number> {
  const one = make();
  try {
    const { refused } = await one.ask(siegeStart(castle, readyArmy(ARMIES[0]!.key, 0), Controller.computer), 0);
    return refused;
  } finally { one.close(); }
}

/** Lets the armies of the lords attack a castle from every side, several at a time, and keeps what comes of it. */
export class Trial {
  /** By place in `ATTACKS`. */
  readonly verdicts = signal<readonly (Verdict | undefined)[]>(ATTACKS.map(() => undefined));
  readonly failed = signal(false);
  readonly #judges: Judge[] = [];

  constructor(castle: Castle, make: () => Judge = judge, count: number = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))) {
    const open = ATTACKS.map((_, i) => i);
    for (let i = 0; i < count; i++) {
      const one = make();
      this.#judges.push(one);
      const next = async (): Promise<void> => {
        for (let at = open.shift(); at !== undefined; at = open.shift()) {
          const { army, side } = ATTACKS[at]!;
          const verdict = await one.ask(siegeStart(castle, readyArmy(army, side), Controller.computer), SIEGE_TICKS);
          this.verdicts.value = this.verdicts.peek().map((old, j) => (j === at ? verdict : old));
        }
        one.close();
      };
      next().catch((error: unknown) => { console.error(error); this.failed.value = true; this.stop(); });
    }
  }
  stop(): void { for (const one of this.#judges.splice(0)) one.close(); }
}

export const isDone = (verdicts: readonly (Verdict | undefined)[]): verdicts is readonly Verdict[] => verdicts.every(Boolean);
/** The score a castle begins with: how long it lasted in the worst of these attacks. */
export const lasted = (verdicts: readonly (Verdict | undefined)[]): number => Math.min(SIEGE_TICKS, ...verdicts.flatMap((one) => (one?.fell ? [one.ticks] : [])));
