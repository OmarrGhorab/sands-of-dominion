import { signal, type ReadonlySignal } from "@preact/signals";
import type { Castle } from "./castle.ts";
import { same } from "./draft.ts";

/** A castle of this player, on this computer. */
export interface OwnCastle {
  id: string;
  name: string;
  castle: Castle;
  savedAt: number;
  /** Where it is published, as it was then. */
  code?: string;
}

const PLACE = "sod.castles";

/** The castles that were built on this computer, newest first. Where the browser forbids storage they last for the visit. */
export class CastleShelf {
  readonly #castles = signal<readonly OwnCastle[]>([]);
  readonly #storage: Storage | undefined;

  constructor(storage: Storage | undefined) {
    this.#storage = storage;
    try {
      const kept: unknown = JSON.parse(storage?.getItem(PLACE) ?? "[]");
      if (Array.isArray(kept)) this.#castles.value = kept as OwnCastle[];
    } catch { /* A damaged shelf is an empty one. */ }
  }
  get castles(): ReadonlySignal<readonly OwnCastle[]> { return this.#castles; }
  find(id: string): OwnCastle | undefined { return this.#castles.peek().find((one) => one.id === id); }

  /**
   * Puts a castle in front of the others. What is published is the castle as it was, so a changed one has to be published anew.
   * Returns false when the storage is full or closed, and then the castle only lasts for this visit.
   */
  keep(id: string, name: string, castle: Castle): boolean {
    const old = this.find(id);
    const code = old?.code && old.name === name && same(old.castle, castle) ? old.code : undefined;
    return this.#write([{ id, name, castle, savedAt: Date.now(), ...(code && { code }) }, ...this.#castles.peek().filter((one) => one.id !== id)]);
  }
  remove(id: string): void { this.#write(this.#castles.peek().filter((one) => one.id !== id)); }
  /** Notes where a castle is published, or that it is no longer. */
  publish(id: string, code: string | undefined): void {
    this.#write(this.#castles.peek().map((one) => {
      if (one.id !== id) return one;
      const { code: _, ...rest } = one;
      return code ? { ...rest, code } : rest;
    }));
  }
  #write(castles: readonly OwnCastle[]): boolean {
    this.#castles.value = castles;
    try { this.#storage?.setItem(PLACE, JSON.stringify(castles)); return this.#storage !== undefined; } catch { return false; }
  }
}
