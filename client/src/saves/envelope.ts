import type { Stamp } from "../conquest/campaign";
import type { MapRules } from "../game/edit";

/**
 * A save file: `SODS`, format version, header length, a JSON header that can be read without unpacking the world, then
 * the engine's own save, gzipped. The header carries a SHA-256 of the packed bytes, so a damaged file is never loaded.
 */
const MAGIC = 0x53444f53; // "SODS" little-endian
export const FORMAT = 1;
const PREFIX = 12;

export interface SaveDetails {
  name: string;
  /** Milliseconds since 1970. */
  savedAt: number;
  gameVersion: string;
  /** ABI of the simulation that wrote the world. */
  simulation: number;
  map: number;
  size: number;
  seed: string;
  tick: number;
  day: number;
  season: number;
  /** Small picture of the map as a data URL. */
  preview: string;
  /** Campaign mission id, for saves made during one. */
  mission?: string;
  /** The battle of a conquest that this match decides. */
  conquest?: Stamp;
  /** What a victory counts for, see `campaign/feats.ts`. */
  feats?: readonly string[];
  /** For a map from the editor, and for saves of matches on it. */
  rules?: MapRules;
  /** Still open for editing: a map, not a saved match. */
  editable?: boolean;
}
interface Header extends SaveDetails { hash: string }

export class SaveError extends Error {
  constructor(readonly reason: "not_a_save" | "damaged" | "newer_version") { super(reason); }
}

const through = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>)).arrayBuffer());
const hashOf = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

export async function pack(details: SaveDetails, world: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const packed = await through(new Uint8Array(world), new CompressionStream("gzip"));
  const header = new TextEncoder().encode(JSON.stringify({ ...details, hash: await hashOf(packed) } satisfies Header));
  const file = new Uint8Array(PREFIX + header.length + packed.length);
  const view = new DataView(file.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, FORMAT, true);
  view.setUint32(8, header.length, true);
  file.set(header, PREFIX);
  file.set(packed, PREFIX + header.length);
  return file;
}

function open(file: Uint8Array<ArrayBuffer>): { header: Header; packed: Uint8Array<ArrayBuffer> } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < PREFIX || view.getUint32(0, true) !== MAGIC) throw new SaveError("not_a_save");
  if (view.getUint32(4, true) > FORMAT) throw new SaveError("newer_version");
  const end = PREFIX + view.getUint32(8, true);
  if (end > file.length) throw new SaveError("damaged");
  try {
    return { header: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(file.subarray(PREFIX, end))) as Header, packed: file.slice(end) };
  } catch {
    throw new SaveError("damaged");
  }
}

export function readDetails(file: Uint8Array<ArrayBuffer>): SaveDetails {
  const { hash: _, ...details } = open(file).header;
  return details;
}

/** The engine's save bytes, after checking them. */
export async function unpack(file: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const { header, packed } = open(file);
  if ((await hashOf(packed)) !== header.hash) throw new SaveError("damaged");
  return through(packed, new DecompressionStream("gzip"));
}
