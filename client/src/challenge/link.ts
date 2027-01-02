import { BUILDINGS, DUTIES, LANDS, UNITS } from "../generated/data.ts";
import type { Castle } from "./castle.ts";
import { YARD_SIZE } from "./draft.ts";

/** First byte of a castle in a link. A reader that doesn't know it says so instead of guessing. */
const FORMAT = 1;
const MARK = "castle=";
/** Longer than any castle that the purse pays for. */
const MOST_BYTES = 16_384;

/** What a link leads to: a castle that the server keeps and counts attacks on, or one that travels in the link itself. */
export type Shared = { code: string } | { castle: Castle; name: string };

const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const bytesOf = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (one) => one.charCodeAt(0));

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, most = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    length += part.value.length;
    if (length > most) { await reader.cancel(); throw new Error("Too long"); }
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** A castle as text that fits into a link. */
export async function pack({ land, buildings, men }: Castle, name: string): Promise<string> {
  const title = new TextEncoder().encode(name.slice(0, 40));
  const words = [FORMAT, land, title.length, ...title, buildings.length & 255, buildings.length >> 8, ...buildings.flat(), ...men.flat()];
  return base64(await through(Uint8Array.from(words), new CompressionStream("deflate-raw")));
}
/** Undefined for anything but a castle. Whether it keeps to the rules is for the engine to say. */
export async function unpack(text: string): Promise<{ castle: Castle; name: string } | undefined> {
  try {
    const bytes = await through(bytesOf(text), new DecompressionStream("deflate-raw"), MOST_BYTES);
    const [format, land = 0, title = 0] = bytes;
    if (format !== FORMAT || land >= LANDS.length) return undefined;
    const name = new TextDecoder().decode(bytes.subarray(3, 3 + title));
    const count = bytes[3 + title]! | (bytes[4 + title]! << 8), first = 5 + title, men = first + count * 4;
    if (!(men <= bytes.length) || (bytes.length - men) % 5) return undefined;
    const castle: Castle = {
      land,
      buildings: Array.from({ length: count }, (_, i) => [...bytes.subarray(first + i * 4, first + i * 4 + 4)] as unknown as Castle["buildings"][number]),
      men: Array.from({ length: (bytes.length - men) / 5 }, (_, i) => [...bytes.subarray(men + i * 5, men + i * 5 + 5)] as unknown as Castle["men"][number]),
    };
    const known = castle.buildings.every(([kind, x, y, turn]) => kind < BUILDINGS.length && x < YARD_SIZE && y < YARD_SIZE && turn < 4)
      && castle.men.every(([kind, x, y, top, duty]) => kind < UNITS.length && x < YARD_SIZE && y < YARD_SIZE && top < 2 && duty < DUTIES.length);
    return known ? { castle, name } : undefined;
  } catch {
    return undefined;
  }
}

/** The address of this game with something behind it. */
const address = (what: string): string => `${location.href.split("#")[0]}#${MARK}${what}`;
export const linkTo = (code: string): string => address(code);
export const linkWith = async (castle: Castle, name: string): Promise<string> => address(`~${await pack(castle, name)}`);

/** What the part of an address after the # leads to, or undefined when that is not a castle. */
export async function readLink(hash: string): Promise<Shared | "broken" | undefined> {
  const at = hash.indexOf(MARK);
  if (at < 0) return undefined;
  const what = hash.slice(at + MARK.length);
  if (what.startsWith("~")) return (await unpack(what.slice(1))) ?? "broken";
  const code = what.toUpperCase();
  return /^[A-Z0-9_]{4,20}$/.test(code) ? { code } : "broken";
}
