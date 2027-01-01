import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3, type Mesh, type Object3D } from "three/webgpu";
import { Motion, motionOf } from "./motion";
import { materialId } from "./palette";

export type Point = readonly [number, number, number];

export interface ModelInfo {
  parts?: Record<string, { pivot: Point; parent?: string }>;
  anchors?: Partial<Record<"smoke" | "fire" | "flag" | "garrison", Point[]>>;
}

/** A model as one geometry. 16 floats per vertex: position, normal, material, motion, parent motion, occlusion, two pivots. */
export interface Model {
  readonly vertices: Float32Array<ArrayBuffer>;
  readonly index: BufferAttribute;
  readonly info: ModelInfo;
  readonly height: number;
  readonly radius: number;
  /** Names of the materials in it. */
  readonly materials: ReadonlySet<string>;
}

const STRIDE = 16;
const SWATCH = 0.06;

/** Collects parts into one model. */
export class ModelBuilder {
  private readonly vertices: number[] = [];
  private readonly indices: number[] = [];
  private pieces = 0;
  private readonly materials = new Set<string>();

  constructor(private readonly info: ModelInfo = {}) {}

  add(geometry: BufferGeometry, material: string, part = "", transform?: Matrix4): this {
    const id = materialId(material);
    if (id < 0) throw new Error(`Unknown game material "${material}"`);
    this.materials.add(material);
    const described = this.info.parts?.[part];
    const parent = described?.parent;
    const pivot = described?.pivot ?? [0, 0, 0];
    const parentPivot = (parent && this.info.parts?.[parent]?.pivot) || [0, 0, 0];
    const mounted = this.info.parts !== undefined && ("horse" in this.info.parts || "leg_fl" in this.info.parts);
    const motion = motionOf(part, mounted);
    const parentMotion = parent ? motionOf(parent, mounted) : Motion.none;
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const normalMatrix = transform && new Matrix3().getNormalMatrix(transform);
    const base = this.vertices.length / STRIDE;
    // The fraction of the material number tells pieces apart, so that the awnings of one market differ in color.
    const piece = material === "cloth" ? pieces(geometry) : undefined;
    const first = this.pieces++;
    const p = new Vector3();
    const n = new Vector3();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      if (transform) { p.applyMatrix4(transform); n.applyMatrix3(normalMatrix!).normalize(); }
      this.vertices.push(p.x, p.y, p.z, n.x, n.y, n.z, id + ((first + (piece?.[i] ?? 0)) % 7) * SWATCH, motion, parentMotion, 1, ...pivot, ...parentPivot);
    }
    const index = geometry.index;
    const flipped = (transform?.determinant() ?? 1) < 0;
    const count = index?.count ?? position.count;
    for (let i = 0; i < count; i += 3) {
      const at = (k: number) => base + (index ? index.getX(i + k) : i + k);
      this.indices.push(at(0), at(flipped ? 2 : 1), at(flipped ? 1 : 2));
    }
    return this;
  }

  build(): Model {
    const vertices = new Float32Array(this.vertices);
    let height = 0;
    let radius = 0;
    for (let i = 0; i < vertices.length; i += STRIDE) {
      height = Math.max(height, vertices[i + 1]!);
      radius = Math.max(radius, Math.hypot(vertices[i]!, vertices[i + 2]!));
    }
    occlude(vertices, this.indices);
    const wide = vertices.length / STRIDE > 65535;
    return {
      vertices, height, radius, info: this.info, materials: this.materials,
      index: new BufferAttribute(wide ? new Uint32Array(this.indices) : new Uint16Array(this.indices), 1),
    };
  }
}

/** Numbers the loose pieces of a mesh, per vertex: vertices at one place or in one triangle belong together. */
function pieces(geometry: BufferGeometry): number[] {
  const position = geometry.getAttribute("position");
  const leader = Array.from({ length: position.count }, (_, i) => i);
  const find = (i: number): number => { while (leader[i] !== i) i = leader[i] = leader[leader[i]!]!; return i; };
  const places = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const place = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => v.toFixed(3)).join();
    const twin = places.get(place);
    if (twin === undefined) places.set(place, i);
    else leader[find(i)] = find(twin);
  }
  const { index } = geometry;
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const at = (k: number) => find(index ? index.getX(i + k) : i + k);
    leader[at(1)] = at(0);
    leader[at(2)] = at(0);
  }
  const numbers = new Map<number, number>();
  return leader.map((_, i) => { const top = find(i); if (!numbers.has(top)) numbers.set(top, numbers.size); return numbers.get(top)!; });
}

/** Flattens a loaded glTF scene. Node names are `material` or `part:material`. */
export function flatten(root: Object3D, info: ModelInfo): Model {
  const builder = new ModelBuilder(info);
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!(node as Mesh).isMesh) return;
    // three strips the colon from `name`; the glTF loader keeps the original.
    let named: Object3D | null = node;
    while (named && !(named.userData["name"] as string | undefined)) named = named.parent;
    const name = (named?.userData["name"] as string | undefined) ?? node.name;
    const [first, second] = name.split(":") as [string, string | undefined];
    const material = second ?? first;
    const clean = materialId(material) >= 0 ? material : material.replace(/[._]?\d+$/, "");
    builder.add((node as Mesh).geometry, materialId(clean) >= 0 ? clean : "stone", second ? first : "", node.matrixWorld);
  });
  return builder.build();
}

const CELL = 0.3;
const RAYS: Vector3[] = [];
for (let i = 0; i < 14; i++) {
  const y = 0.12 + (0.86 * (i + 0.5)) / 14;
  const r = Math.sqrt(1 - y * y);
  RAYS.push(new Vector3(Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r));
}

/** Darkens corners and undersides per vertex by marching short rays through a coarse grid of the model and the ground. */
function occlude(vertices: Float32Array, indices: readonly number[]): void {
  const solid = new Set<number>();
  const key = (x: number, y: number, z: number) => (Math.floor(x / CELL) + 512) * 1048576 + (Math.floor(y / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const at = (out: Vector3, i: number) => out.fromArray(vertices, indices[i]! * STRIDE);
  for (let t = 0; t < indices.length; t += 3) {
    at(a, t); at(b, t + 1); at(c, t + 2);
    const steps = Math.min(48, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / CELL) + 1);
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const u = i / steps;
      const v = j / steps;
      const w = 1 - u - v;
      solid.add(key(a.x * w + b.x * u + c.x * v, a.y * w + b.y * u + c.y * v, a.z * w + b.z * u + c.z * v));
    }
  }
  const up = new Vector3(0, 1, 0);
  const normal = new Vector3();
  const tangent = new Vector3();
  const bitangent = new Vector3();
  const ray = new Vector3();
  for (let i = 0; i < vertices.length; i += STRIDE) {
    normal.fromArray(vertices, i + 3);
    tangent.crossVectors(Math.abs(normal.y) > 0.9 ? ray.set(1, 0, 0) : up, normal).normalize();
    bitangent.crossVectors(normal, tangent);
    let hits = 0;
    for (const r of RAYS) {
      ray.copy(tangent).multiplyScalar(r.x).addScaledVector(bitangent, r.z).addScaledVector(normal, r.y);
      for (let d = CELL * 1.8; d < 2.6; d += CELL) {
        const y = vertices[i + 1]! + ray.y * d;
        if (y < -0.05 || solid.has(key(vertices[i]! + ray.x * d, y, vertices[i + 2]! + ray.z * d))) { hits += 1 - d / 3.2; break; }
      }
    }
    vertices[i + 9] = 1 - (hits / RAYS.length) * 0.95;
  }
}
