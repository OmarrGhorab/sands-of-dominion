/** Binary match frames. The bytes are defined in docs/NETWORK_PROTOCOL.md and `server/crates/protocol/src/wire.rs`. */

/** Must equal `PROTOCOL_VERSION` in `server/crates/protocol`. */
export const PROTOCOL_VERSION = 6;
/** A reply code beside the `Reject` codes: too many requests, nobody judged this one. */
export const THROTTLED = 255;

const COMMANDS = 0x01, ACK = 0x02, INSPECT = 0x03, CHECK_BUILD = 0x04, PING = 0x05;
const VIEW = 0x81, VIEW_DEFLATED = 0x82, REPLY = 0x83, INSPECTED = 0x84, PONG = 0x85;

export class Reader {
  #at = 0;
  constructor(private readonly bytes: Uint8Array) {}

  byte(): number {
    const value = this.bytes[this.#at++];
    if (value === undefined) throw new RangeError("The frame ends too early");
    return value;
  }

  unsigned(): number {
    let value = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = this.byte();
      value |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80);
    return value >>> 0;
  }

  signed(): number {
    const value = this.unsigned();
    return (value >>> 1) ^ -(value & 1);
  }

  words(): Int32Array {
    return Int32Array.from({ length: this.unsigned() }, () => this.signed());
  }

  take(count: number): Uint8Array {
    const taken = this.bytes.subarray(this.#at, this.#at + count);
    if (taken.length !== count) throw new RangeError("The frame ends too early");
    this.#at += count;
    return taken;
  }

  rest(): Uint8Array {
    return this.take(this.bytes.length - this.#at);
  }
}

function frame(kind: number, numbers: Iterable<number>, signed: Iterable<readonly number[]> = []): Uint8Array<ArrayBuffer> {
  const bytes = [kind];
  const unsigned = (value: number): void => {
    for (value >>>= 0; value >= 0x80; value >>>= 7) bytes.push((value & 0x7f) | 0x80);
    bytes.push(value);
  };
  for (const number of numbers) unsigned(number);
  for (const words of signed) {
    unsigned(words.length);
    for (const word of words) unsigned((word << 1) ^ (word >> 31));
  }
  return new Uint8Array(bytes);
}

/** Commands numbered `seq`, `seq + 1`, ... */
export const commandsFrame = (seq: number, commands: readonly (readonly number[])[]): Uint8Array<ArrayBuffer> => frame(COMMANDS, [seq, commands.length], commands);
export const ackFrame = (view: number): Uint8Array<ArrayBuffer> => frame(ACK, [view]);
export const inspectFrame = (seq: number, building: number): Uint8Array<ArrayBuffer> => frame(INSPECT, [seq, building]);
export const checkBuildFrame = (seq: number, kind: number, x: number, y: number, rotation: number): Uint8Array<ArrayBuffer> => frame(CHECK_BUILD, [seq, kind, x, y, rotation]);
export const pingFrame = (sent: number): Uint8Array<ArrayBuffer> => frame(PING, [sent]);

export type ServerFrame =
  | { kind: "view"; number: number; /** The view this one is relative to, 0 for a full view. */ base: number; deflated: boolean; payload: Uint8Array }
  | { kind: "reply"; seq: number; code: number }
  | { kind: "inspected"; seq: number; words: Int32Array }
  | { kind: "pong"; sent: number };

export function decodeFrame(bytes: Uint8Array): ServerFrame {
  const reader = new Reader(bytes);
  const kind = reader.byte();
  switch (kind) {
    case VIEW:
    case VIEW_DEFLATED: return { kind: "view", number: reader.unsigned(), base: reader.unsigned(), deflated: kind === VIEW_DEFLATED, payload: reader.rest() };
    case REPLY: return { kind: "reply", seq: reader.unsigned(), code: reader.unsigned() };
    case INSPECTED: return { kind: "inspected", seq: reader.unsigned(), words: reader.words() };
    case PONG: return { kind: "pong", sent: reader.unsigned() };
    default: throw new RangeError(`Unknown frame kind ${kind}`);
  }
}

export async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
