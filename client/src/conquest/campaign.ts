import { signal, type ReadonlySignal } from "@preact/signals";
import { ConquestOrder, Reject } from "../generated/interface";
import { loadEngine } from "../simulation/load";
import type { Source } from "../simulation/instance";
import { War, type Battle, type Force, type Piece, type WarView } from "./war";

/** Which battle a match decides. A save from one that is long over must not decide another. */
export interface Stamp { war: string; turn: number; from: number; to: number; /** The person attacks. */ attack: boolean }
/** Where the browser keeps the war. */
export interface WarStore { war(): Promise<{ id: string; bytes: Uint8Array } | undefined>; keepWar(id: string, bytes: Uint8Array): Promise<void> }

/** The war that this browser remembers. What the map shows is `view`, and every order is stored at once. */
export class Conquest {
  readonly #view = signal<WarView | undefined>(undefined);
  /** The stored war could not be read, so that a new one has to begin. */
  readonly lost = signal(false);
  readonly #store: WarStore;
  readonly #engine: () => Promise<Source>;
  #war: War | undefined;
  #id = "";
  #opening: Promise<void> | undefined;

  constructor(store: WarStore, engine: () => Promise<Source> = loadEngine) { this.#store = store; this.#engine = engine; }

  /** Undefined until somebody begins a war, or the last one is open. */
  get view(): ReadonlySignal<WarView | undefined> { return this.#view; }

  /** Goes on with the stored war, if there is one. */
  open(): Promise<void> { return (this.#opening ??= this.#resume()); }

  async #resume(): Promise<void> {
    // Without storage a war lasts as long as the page.
    const kept = await this.#store.war().catch(() => undefined);
    if (!kept) return;
    try {
      this.#war = await War.load(await this.#engine(), kept.bytes);
      this.#id = kept.id;
      this.#view.value = this.#war.view();
    } catch (error) {
      console.warn(error);
      this.lost.value = true;
    }
  }

  async begin(difficulty: number, ire: readonly number[]): Promise<void> {
    const war = await War.create(await this.#engine(), crypto.getRandomValues(new Int32Array(1))[0]!, difficulty, ire);
    this.#opening = Promise.resolve();
    this.#war = war;
    this.#id = crypto.randomUUID();
    this.lost.value = false;
    this.#changed();
  }

  castle(region: number): Piece[] { return this.#war?.castle(region) ?? []; }

  /** Each returns a `Reject` code. */
  recruit(region: number, kind: number, count: number): number { return this.#order((war) => war.command(ConquestOrder.recruit, region, kind, count)); }
  repair(region: number): number { return this.#order((war) => war.command(ConquestOrder.repair, region)); }
  march(from: number, to: number, force: Force): number { return this.#order((war) => war.march(from, to, force)); }
  endTurn(): number { return this.#order((war) => war.command(ConquestOrder.endTurn)); }
  /** The open battle is left to the commander. */
  delegate(): number { return this.#order((war) => war.command(ConquestOrder.delegate)); }
  callOff(): number { return this.#order((war) => war.command(ConquestOrder.callOff)); }

  /** The open battle as a match, and how to recognise it again. */
  battle(): (Battle & { stamp: Stamp }) | undefined {
    const stamp = this.#stamp();
    return stamp && { ...this.#war!.battle(), stamp };
  }
  isOpen(stamp: Stamp): boolean {
    const now = this.#stamp();
    return !!now && now.war === stamp.war && now.turn === stamp.turn && now.from === stamp.from && now.to === stamp.to;
  }
  /** The castle and the men of seat 0 and of seat 1 after the battle. */
  settle(stamp: Stamp, person: Int32Array, lord: Int32Array): number { return this.isOpen(stamp) ? this.#order((war) => war.settle(person, lord)) : Reject.notAvailable; }

  #stamp(): Stamp | undefined {
    const view = this.#view.peek();
    return view?.march && { war: this.#id, turn: view.turn, from: view.march.from, to: view.march.to, attack: view.march.attacker === 0 };
  }
  #order(give: (war: War) => number): number {
    if (!this.#war) return Reject.notAvailable;
    const reason = give(this.#war);
    if (reason === Reject.ok) this.#changed();
    return reason;
  }
  #changed(): void {
    this.#view.value = this.#war!.view();
    void this.#store.keepWar(this.#id, this.#war!.save()).catch((error: unknown) => console.warn(error));
  }
}
