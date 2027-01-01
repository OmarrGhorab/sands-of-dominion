import { Command, PlayerRecord, Reject } from "../../generated/interface";
import type { GameLink } from "../../game/contract";
import { View, records } from "../../game/view";
import { applyDelta } from "./delta";
import type { MatchInfo } from "./messages";
import { ackFrame, checkBuildFrame, commandsFrame, inflate, inspectFrame, type ServerFrame } from "./wire";

export interface LinkTransport {
  /** Returns false when there is no connection. */
  frame(bytes: Uint8Array<ArrayBuffer>): boolean;
  join(link: OnlineLink): void;
  leave(link: OnlineLink): void;
}

/** A match on the server. Survives reconnecting: the next view is then a full one. */
export class OnlineLink implements GameLink {
  /** The match is over. Nothing has to be left any more. */
  ended = false;
  readonly #listeners = new Set<(view: View) => void>();
  readonly #replies = new Map<number, (code: number) => void>();
  readonly #inspections = new Map<number, (words: Int32Array | undefined) => void>();
  /** Commands given in the same moment travel in one frame. */
  #batch: { words: readonly number[]; resolve: (code: number) => void }[] = [];
  #sequence = 0;
  #joined = false;
  #closed = false;
  #resigned = false;
  #base: Int32Array | undefined;
  #number = 0;
  #last: View | undefined;
  /** Views inflate asynchronously but must be applied in order. */
  #work: Promise<void> = Promise.resolve();

  constructor(readonly info: MatchInfo, private readonly transport: LinkTransport) {}

  /** The first listener tells the server that this player has finished loading. */
  onView(listener: (view: View) => void): () => void {
    this.#listeners.add(listener);
    if (!this.#joined) this.join();
    else if (this.#last) listener(this.#last);
    return () => this.#listeners.delete(listener);
  }

  async send(words: readonly number[]): Promise<number> {
    const code = await new Promise<number>((resolve) => {
      this.#batch.push({ words, resolve });
      if (this.#batch.length === 1) queueMicrotask(() => this.#flush());
    });
    if (words[0] === Command.surrender && code === Reject.ok) this.#resigned = true;
    return code;
  }

  inspect(building: number): Promise<Int32Array | undefined> {
    return new Promise((resolve) => {
      const seq = ++this.#sequence;
      if (this.transport.frame(inspectFrame(seq, building))) this.#inspections.set(seq, resolve);
      else resolve(undefined);
    });
  }

  checkBuild(kind: number, x: number, y: number, rotation: number): Promise<number> {
    return new Promise((resolve) => {
      const seq = ++this.#sequence;
      if (this.transport.frame(checkBuildFrame(seq, kind, x, y, rotation))) this.#replies.set(seq, resolve);
      else resolve(Reject.notAvailable);
    });
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.interrupted();
    if (this.#joined) this.transport.leave(this);
  }

  /** Asks for views, at first and after every interruption. */
  join(): void {
    if (this.#closed) return;
    this.#joined = true;
    this.transport.join(this);
  }

  /** Whether the match has begun to send views and this side still wants them. */
  get active(): boolean { return this.#joined && !this.#closed; }

  /** Whether this player can still win. */
  get fighting(): boolean {
    if (this.info.you === null || this.#resigned) return false;
    const view = this.#last;
    if (!view) return true;
    return [...records(view.players)].some((at) => PlayerRecord.id(view.words, at) === this.info.you && PlayerRecord.alive(view.words, at) !== 0);
  }

  /** The connection is gone. What was asked for on it will not be answered. */
  interrupted(): void {
    for (const resolve of this.#replies.values()) resolve(Reject.notAvailable);
    for (const resolve of this.#inspections.values()) resolve(undefined);
    this.#replies.clear();
    this.#inspections.clear();
  }

  receive(frame: ServerFrame): void {
    if (frame.kind === "reply") {
      const resolve = this.#replies.get(frame.seq) ?? this.#inspectionRefused(frame.seq);
      this.#replies.delete(frame.seq);
      resolve?.(frame.code);
    } else if (frame.kind === "inspected") {
      this.#inspections.get(frame.seq)?.(frame.words.length ? frame.words : undefined);
      this.#inspections.delete(frame.seq);
    } else if (frame.kind === "view") {
      const payload = frame.deflated ? inflate(frame.payload) : frame.payload;
      this.#work = this.#work.then(async () => this.#show(frame.number, frame.base, await payload)).catch((error: unknown) => {
        // Without this view the following ones make no sense. A full view repairs everything.
        console.error("A view could not be read, asking for a new start", error);
        this.#base = undefined;
        this.join();
      });
    }
  }

  /** Waits until everything received so far has been shown. */
  settled(): Promise<void> { return this.#work; }

  #show(number: number, base: number, payload: Uint8Array): void {
    // Leftovers from before a new start.
    if (this.#closed || (base !== 0 && (base !== this.#number || !this.#base))) return;
    const words = applyDelta(base === 0 ? undefined : this.#base, payload);
    this.#base = words;
    this.#number = number;
    this.transport.frame(ackFrame(number));
    this.#last = new View(words);
    for (const listener of this.#listeners) listener(this.#last);
  }

  /** A throttled inspection is answered like a command. */
  #inspectionRefused(seq: number): ((code: number) => void) | undefined {
    const resolve = this.#inspections.get(seq);
    this.#inspections.delete(seq);
    return resolve && (() => resolve(undefined));
  }

  #flush(): void {
    const batch = this.#batch;
    this.#batch = [];
    for (let start = 0; start < batch.length; start += MAX_BATCH) {
      const part = batch.slice(start, start + MAX_BATCH);
      const first = this.#sequence + 1;
      this.#sequence += part.length;
      const sent = this.transport.frame(commandsFrame(first, part.map(({ words }) => words)));
      part.forEach(({ resolve }, i) => { if (sent) this.#replies.set(first + i, resolve); else resolve(Reject.notAvailable); });
    }
  }
}

const MAX_BATCH = 32;
