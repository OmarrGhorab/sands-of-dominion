import {
  BufferAttribute, DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, NearestFilter, NoColorSpace, RGBAFormat, SRGBColorSpace, Texture,
} from "three/webgpu";
import type { Shape } from "./batch";

/** Rows of bone matrices, one row per moment. `stride` is metres covered in one round. */
export interface Clip {
  first: number; count: number; rate: number;
  stride?: number;
  /** Ends drawn back for the next blow, and waits there. */
  hold?: boolean;
  /** Played to its last moment and no further. */
  once?: boolean;
}

export type ClipName = "idle" | "walk" | "run" | "charge" | "attack" | "shoot" | "work" | "repair" | "carry" | "die"
  | "sit" | "talk" | "cheer" | "fly" | "glide";
export type Clips = Partial<Record<ClipName, Clip>> & { idle: Clip; walk: Clip };

interface Header {
  bones: number;
  height: number;
  clips: Clips;
  levels: { vertices: [number, number]; indices: [number, number] }[];
  vertices: [number, number];
  indices: [number, number];
  poses: [number, number];
  wick?: Wick;
}

/** Where a figure holds something that burns: a bone and a place in rest pose, in metres. */
export interface Wick { bone: number; at: [number, number, number] }

/** A person, or a rider with the mount: one skinned mesh in three levels of detail, its pictures and its clips. */
export interface Figure {
  readonly clips: Clips;
  readonly height: number;
  /** From the finest to the coarsest. */
  readonly levels: readonly Shape[];
  /** Three texels per bone and a row per moment: the upper rows of a skinning matrix. */
  readonly poses: DataTexture;
  readonly color: Texture;
  readonly wick?: Wick;
  /** Roughness, metal, and how much the cloth takes the player's color. */
  readonly surface: Texture;
  /** Normals of the rest pose. */
  readonly normal: Texture;
}

/** Bytes per vertex: place (4 × 16 bit, the last unused), picture coordinates (2 × 16), four bones and four weights. */
const VERTEX = 20;
/** Places are stored in this part of a metre, which reaches four metres each way. */
export const PLACE_SCALE = 32767 / 8192;

/** Reads what `studio/characters/bake.py` writes. */
export function readFigure(file: ArrayBuffer): Pick<Figure, "clips" | "height" | "levels" | "poses" | "wick"> {
  const length = new DataView(file).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length))) as Header;
  const body = 4 + length;
  const levels = header.levels.map(({ vertices: [first, count], indices: [start, size] }): Shape => {
    const from = body + header.vertices[0] + first * VERTEX;
    // One kind of number per buffer, which is what every graphics interface can read.
    const place = new Int16Array(count * 4);
    const uv = new Uint16Array(count * 2);
    const bones = new Uint8Array(count * 4);
    const weights = new Uint8Array(count * 4);
    const shorts = new Int16Array(file.slice(from, from + count * VERTEX));
    const bytes = new Uint8Array(shorts.buffer);
    for (let i = 0; i < count; i++) {
      place.set(shorts.subarray(i * 10, i * 10 + 3), i * 4);
      uv.set(shorts.subarray(i * 10 + 4, i * 10 + 6), i * 2);
      bones.set(bytes.subarray(i * VERTEX + 12, i * VERTEX + 16), i * 4);
      weights.set(bytes.subarray(i * VERTEX + 16, i * VERTEX + 20), i * 4);
    }
    return {
      attributes: {
        position: new BufferAttribute(place, 4, true), uv: new BufferAttribute(uv, 2, true),
        bones: new BufferAttribute(bones, 4), weights: new BufferAttribute(weights, 4, true),
      },
      index: new BufferAttribute(new Uint16Array(file.slice(body + header.indices[0] + start * 2, body + header.indices[0] + (start + size) * 2)), 1),
    };
  });
  const rows = new Uint16Array(file.slice(body + header.poses[0], body + header.poses[0] + header.poses[1]));
  const poses = new DataTexture(rows, header.bones * 3, rows.length / (header.bones * 12), RGBAFormat, HalfFloatType);
  poses.minFilter = poses.magFilter = NearestFilter;
  poses.needsUpdate = true;
  return { clips: header.clips, height: header.height, levels, poses, ...(header.wick && { wick: header.wick }) };
}

/** Loads figures when they are first asked for. */
export class FigureLibrary {
  private readonly figures = new Map<string, Figure | "coming" | "missing">();
  private names: ReadonlySet<string> = new Set();
  private disposed = false;
  private pending = 0;

  async open(): Promise<void> {
    try {
      const response = await fetch("/figures/figures.json");
      if (response.ok) this.names = new Set(Object.keys((await response.json()) as object));
    } catch {
      // No catalogue: units keep their simple shapes.
    }
  }

  get loading(): boolean {
    return this.pending > 0;
  }

  /** One of those who share a part: `share` from 0 to 1 decides which. */
  look(key: string, share: number): string {
    return share > 0.5 && this.names.has(`${key}_b`) ? `${key}_b` : key;
  }

  /** The figure, or nothing while it is on its way or when there is none. */
  get(key: string): Figure | undefined {
    const known = this.figures.get(key);
    if (known === undefined && this.names.has(key)) { this.figures.set(key, "coming"); void this.load(key); }
    return typeof known === "object" ? known : undefined;
  }

  /** A new graphics device needs every picture again. */
  forget(): void {
    for (const figure of this.figures.values()) if (typeof figure === "object") for (const map of [figure.poses, figure.color, figure.surface, figure.normal]) map.dispose();
    this.figures.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.forget();
  }

  private async load(key: string): Promise<void> {
    this.pending++;
    try {
      const [file, color, surface, normal] = await Promise.all([
        fetch(`/figures/${key}.fig`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`)))),
        picture(`/figures/${key}.color.webp`, true), picture(`/figures/${key}.surface.webp`, false), picture(`/figures/${key}.normal.webp`, false),
      ]);
      if (this.disposed) return;
      this.figures.set(key, { ...readFigure(file), color, surface, normal });
    } catch (error) {
      this.figures.set(key, "missing");
      console.warn(`Figure ${key} did not load, its simple shape stays`, error);
    } finally {
      this.pending--;
    }
  }
}

async function picture(path: string, color: boolean): Promise<Texture> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const made = new Texture(image);
  made.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  made.flipY = false;
  made.generateMipmaps = true;
  made.minFilter = LinearMipmapLinearFilter;
  made.magFilter = LinearFilter;
  made.anisotropy = 4;
  made.needsUpdate = true;
  return made;
}
