import { signal, type ReadonlySignal } from "@preact/signals";
import type { GameLink } from "../game/contract";
import { View } from "../game/view";
import { Reject } from "../generated/interface";
import type { Recording, Reply, Request, Start } from "./protocol";

type Question = Extract<Request, { id: number }>;
type Ask = Question extends infer One ? One extends Question ? Omit<One, "id"> : never : never;

/** A match that runs on this computer, in its own worker. */
export class LocalMatch implements GameLink {
  readonly #worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  readonly #listeners = new Set<(view: View) => void>();
  readonly #open = new Map<number, (value: unknown) => void>();
  readonly #speed = signal(1);
  readonly #paused = signal(false);
  readonly #load = signal({ tickMs: 0, bytes: 0 });
  #last: View | undefined;
  #id = 0;
  #closed = false;
  /** Called once when the simulation stops for good. */
  onFailure: (message: string) => void = () => undefined;

  constructor(start: Start, viewer: number, replay?: Recording) {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (this.#closed) return;
      if (data.kind === "view") {
        this.#load.value = { tickMs: data.tickMs, bytes: data.bytes };
        this.#last = new View(data.words);
        for (const listener of this.#listeners) listener(this.#last);
      } else if (data.kind === "answer") {
        this.#open.get(data.id)?.(data.value);
        this.#open.delete(data.id);
      } else this.#fail(data.message);
    };
    this.#worker.onerror = (event) => { event.preventDefault(); this.#fail(event.message); };
    this.#tell({ kind: "start", start, viewer, ...(replay ? { replay } : {}) });
  }

  get speed(): ReadonlySignal<number> { return this.#speed; }
  get paused(): ReadonlySignal<boolean> { return this.#paused; }
  /** Milliseconds the last tick took. */
  get load(): ReadonlySignal<{ tickMs: number; bytes: number }> { return this.#load; }
  get tick(): number { return this.#last?.tick ?? 0; }

  onView(listener: (view: View) => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  send(words: readonly number[]): Promise<number> { return this.#ask({ kind: "send", words }) as Promise<number>; }
  inspect(building: number): Promise<Int32Array | undefined> { return this.#ask({ kind: "inspect", building }) as Promise<Int32Array | undefined>; }
  checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number> { return this.#ask({ kind: "checkBuild", building: kind, x, y, rotation }) as Promise<number>; }
  /** The engine's save for this moment. */
  capture(): Promise<Uint8Array> { return this.#ask({ kind: "save" }) as Promise<Uint8Array>; }
  /** What is left of a player's castle and army, as `sod_castle` tells it. Nothing once the match is closed. */
  castle(player: number): Promise<Int32Array | undefined> { return this.#ask({ kind: "castle", player }) as Promise<Int32Array | undefined>; }
  record(): Promise<Recording> { return this.#ask({ kind: "record" }) as Promise<Recording>; }

  setSpeed(speed: number): void { this.#speed.value = speed; this.#pace(); }
  setPaused(paused: boolean): void { this.#paused.value = paused; this.#pace(); }
  seek(tick: number): void { this.#tell({ kind: "seek", tick }); }
  close(): void {
    this.#closed = true;
    this.#worker.terminate();
    this.#release();
  }

  #pace(): void { this.#tell({ kind: "pace", speed: this.#speed.value, paused: this.#paused.value }); }
  #tell(request: Request): void { if (!this.#closed) this.#worker.postMessage(request); }
  #ask(question: Ask): Promise<unknown> {
    if (this.#closed) return Promise.resolve(question.kind === "send" || question.kind === "checkBuild" ? Reject.defeated : undefined);
    return new Promise((resolve) => {
      const id = ++this.#id;
      this.#open.set(id, resolve);
      this.#tell({ ...question, id } as Request);
    });
  }
  #fail(message: string): void {
    if (this.#closed) return;
    this.close();
    this.onFailure(message);
  }
  /** Nobody waits for an answer that will never come. */
  #release(): void {
    for (const resolve of this.#open.values()) resolve(undefined);
    this.#open.clear();
  }
}
