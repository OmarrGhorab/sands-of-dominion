import { View } from "../game/view";
import type { Recording } from "../simulation/protocol";
import type { Moment } from "./moments";
import type { Reply, Request } from "./protocol";

/** Goes through a recorded match in a worker of its own, so that the page stays quick. */
export class Search {
  readonly #worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  #settle: { resolve(reply: Reply): void; reject(error: Error): void } | undefined;
  #watched: (share: number) => void = () => undefined;

  constructor() {
    this.#worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (data.kind === "watched") this.#watched(data.share);
      else if (data.kind === "failed") this.#settle?.reject(new Error(data.message));
      else this.#settle?.resolve(data);
    };
    this.#worker.onerror = (event) => { event.preventDefault(); this.#settle?.reject(new Error(event.message)); };
  }

  /** The best moments of a match for one player, the best one first. */
  async moments(recording: Recording, player: number, watched: (share: number) => void = () => undefined): Promise<Moment[]> {
    this.#watched = watched;
    const reply = await this.#ask({ kind: "scan", recording, player });
    return reply.kind === "moments" ? reply.moments : [];
  }

  /** Everything that happened between two world ticks of that match. */
  async reel(from: number, to: number): Promise<View[]> {
    const reply = await this.#ask({ kind: "reel", from, to });
    return reply.kind === "reel" ? reply.views.map((words) => new View(words)) : [];
  }

  close(): void { this.#worker.terminate(); }

  #ask(request: Request): Promise<Reply> {
    return new Promise((resolve, reject) => { this.#settle = { resolve, reject }; this.#worker.postMessage(request); });
  }
}
