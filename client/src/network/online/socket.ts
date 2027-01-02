import { ABI_VERSION } from "../../generated/interface";
import { OnlineError } from "../contract";
import { ServerError } from "./api";
import type { ClientMessage, ServerMessage } from "./messages";
import { PROTOCOL_VERSION, decodeFrame, pingFrame, type ServerFrame } from "./wire";

export type SocketState = "closed" | "connecting" | "open" | "reconnecting" | "lost";

export interface SocketEvents {
  state(state: SocketState): void;
  message(message: ServerMessage): void;
  frame(frame: ServerFrame): void;
  latency(milliseconds: number): void;
}

type Request = Exclude<ClientMessage, { type: "hello" }>;
interface Pending { resolve(): void; reject(error: Error): void }

const PING_MS = 5_000;
/** The server answers every ping, so this much silence means the connection is dead even if nobody said so. */
const SILENCE_MS = 12_000;
const FIRST_RETRY_MS = 500;
const SLOWEST_RETRY_MS = 8_000;
const GIVE_UP_MS = 120_000;
/** Close codes from here mean that trying again by itself is pointless, for example after signing in elsewhere. */
const REFUSED = 4000;

/** One WebSocket that comes back by itself after an interruption. */
export class Socket {
  #socket: WebSocket | undefined;
  #state: SocketState = "closed";
  #requests = new Map<number, Pending>();
  #sequence = 0;
  #timer: ReturnType<typeof setInterval> | undefined;
  #heard = 0;

  constructor(private readonly server: string, private readonly token: () => Promise<string>, private readonly events: SocketEvents) {}

  get state(): SocketState { return this.#state; }
  /** The browser closes a socket before it says so, for example while the page reloads. */
  get #live(): boolean { return this.#state === "open" && this.#socket?.readyState === WebSocket.OPEN; }

  /** Connects and waits for the welcome. Does nothing when already connected. */
  async connect(): Promise<void> {
    if (this.#state === "open") return;
    this.#set("connecting");
    try {
      await this.#attempt();
    } catch (error) {
      this.#set("lost");
      throw error;
    }
  }

  close(): void {
    this.#set("closed");
    this.#drop(1000);
  }

  /** Resolves once the server has accepted the message. */
  request(message: Request): Promise<void> {
    const id = ++this.#sequence;
    return new Promise((resolve, reject) => {
      if (!this.#live) return reject(new OnlineError("offline"));
      this.#requests.set(id, { resolve, reject });
      this.#socket!.send(JSON.stringify({ request: id, ...message }));
    });
  }

  /** Returns false when there is no connection. */
  frame(bytes: Uint8Array<ArrayBuffer>): boolean {
    if (!this.#live) return false;
    this.#socket!.send(bytes);
    return true;
  }

  #set(state: SocketState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.events.state(state);
  }

  async #attempt(): Promise<void> {
    const token = await this.token();
    if (this.#state === "closed") throw new OnlineError("offline");
    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(`${this.server.replace(/^http/, "ws")}/ws`);
      let refusal: Error | undefined;
      let welcomed = false;
      socket.binaryType = "arraybuffer";
      this.#socket = socket;
      socket.onopen = () => socket.send(JSON.stringify({ type: "hello", protocol: PROTOCOL_VERSION, abi: ABI_VERSION, token } satisfies ClientMessage));
      socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        this.#heard = Date.now();
        if (typeof data !== "string") return this.#binary(new Uint8Array(data));
        const message = JSON.parse(data) as ServerMessage;
        if (message.type === "welcome") {
          welcomed = true;
          this.#watch();
          this.#set("open");
          resolve();
        } else if (message.type === "error" && message.request === null) refusal = new ServerError(message.code, message.message);
        if (!this.#settle(message)) this.events.message(message);
      };
      socket.onclose = ({ code }) => {
        // A socket we gave up on earlier may still report its end.
        if (this.#socket !== socket) return;
        this.#drop();
        reject(refusal ?? new OnlineError("offline"));
        if (!welcomed || this.#state === "closed") return;
        if (code >= REFUSED) this.#set("lost");
        else void this.#return();
      };
    });
  }

  /** Tries again with growing pauses. The randomness keeps a whole server's players from returning at the same moment. */
  async #return(): Promise<void> {
    this.#set("reconnecting");
    const until = Date.now() + GIVE_UP_MS;
    for (let pause = FIRST_RETRY_MS; Date.now() < until; pause = Math.min(pause * 2, SLOWEST_RETRY_MS)) {
      await new Promise((resolve) => setTimeout(resolve, pause * (0.5 + Math.random())));
      if (this.#state !== "reconnecting") return;
      try {
        return await this.#attempt();
      } catch (error) {
        if (error instanceof OnlineError && error.code !== "offline") break;
      }
    }
    if (this.#state === "reconnecting") this.#set("lost");
  }

  #binary(bytes: Uint8Array): void {
    const frame = decodeFrame(bytes);
    if (frame.kind === "pong") this.events.latency((Math.trunc(performance.now()) - frame.sent) >>> 0);
    else this.events.frame(frame);
  }

  #settle(message: ServerMessage): boolean {
    if (message.type !== "done" && (message.type !== "error" || message.request === null)) return false;
    const pending = this.#requests.get(message.request!);
    this.#requests.delete(message.request!);
    if (message.type === "done") pending?.resolve();
    else pending?.reject(new ServerError(message.code, message.message));
    return true;
  }

  #watch(): void {
    clearInterval(this.#timer);
    this.#timer = setInterval(() => {
      if (Date.now() - this.#heard > SILENCE_MS) this.#socket?.close();
      else this.frame(pingFrame(Math.trunc(performance.now())));
    }, PING_MS);
  }

  #drop(code?: number): void {
    clearInterval(this.#timer);
    const socket = this.#socket;
    this.#socket = undefined;
    if (code !== undefined) socket?.close(code);
    for (const { reject } of this.#requests.values()) reject(new OnlineError("offline"));
    this.#requests.clear();
  }
}
