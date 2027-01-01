import {
  DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, Mesh,
  type BufferAttribute, type Material, type Scene,
} from "three/webgpu";
import { STRIDE, type Model } from "./model";
import { clamp } from "./scale";

/** Floats per instance: five vectors, read by the shaders in `materials.ts`. */
export const INSTANCE = 20;

export interface Instance {
  x: number; y: number; z: number; yaw: number;
  /** Units: animation, gait, distance walked, seconds in the animation. Others: height limit, work, damage, spin. */
  a: number; b: number; c: number; d: number;
  /** Team color, linear. */
  red: number; green: number; blue: number;
  /** Fire light, 0 to 1. */
  glow: number;
  seed: number; pitch: number; roll: number;
  /** 1 is solid, below that the instance dissolves. */
  fade: number;
  sx: number; sy: number; sz: number;
  /** Brightness. */
  light: number;
}

export const instance = (over: Partial<Instance> = {}): Instance => ({
  x: 0, y: 0, z: 0, yaw: 0, a: 1e4, b: 0, c: 0, d: 0, red: 0.5, green: 0.4, blue: 0.3, glow: 0,
  seed: 0, pitch: 0, roll: 0, fade: 1, sx: 1, sy: 1, sz: 1, light: 1, ...over,
});

export function writeInstance(out: Float32Array, at: number, i: Instance): void {
  out[at] = i.x; out[at + 1] = i.y; out[at + 2] = i.z; out[at + 3] = i.yaw;
  out[at + 4] = i.a; out[at + 5] = i.b; out[at + 6] = i.c; out[at + 7] = i.d;
  out[at + 8] = i.red; out[at + 9] = i.green; out[at + 10] = i.blue; out[at + 11] = i.glow;
  out[at + 12] = i.seed; out[at + 13] = i.pitch; out[at + 14] = i.roll; out[at + 15] = i.fade;
  out[at + 16] = i.sx; out[at + 17] = i.sy; out[at + 18] = i.sz; out[at + 19] = i.light;
}

/** Geometry with attributes of its own, for a material that is not the one behind every model. */
export interface Shape {
  readonly attributes: Readonly<Record<string, BufferAttribute>>;
  readonly index: BufferAttribute;
}

/** Every copy of one model, in one draw call. Refill between `begin` and `end`. */
export class Batch {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  count = 0;
  private data: Float32Array<ArrayBuffer>;
  private buffer!: InstancedInterleavedBuffer;

  constructor(private readonly scene: Scene, model: Model | Shape, material: Material, options: { castShadow?: boolean; capacity?: number; order?: number } = {}) {
    this.data = new Float32Array((options.capacity ?? 16) * INSTANCE);
    this.mesh = new Mesh(this.shape(model), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.castShadow = options.castShadow ?? true;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = options.order ?? 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Swaps in another model, such as the real one once it has loaded. */
  setModel(model: Model): void {
    const old = this.mesh.geometry;
    this.mesh.geometry = this.shape(model);
    this.mesh.geometry.instanceCount = this.count;
    old.dispose();
  }

  begin(): void {
    this.count = 0;
  }

  push(made: Instance): void {
    this.reserve(this.count + 1);
    writeInstance(this.data, this.count++ * INSTANCE, made);
  }

  /** Adds already packed instances. */
  append(packed: Float32Array): void {
    const count = packed.length / INSTANCE;
    this.reserve(this.count + count);
    this.data.set(packed, this.count * INSTANCE);
    this.count += count;
  }

  end(): void {
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.instanceCount = this.count;
    if (this.count === 0) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.count * INSTANCE);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
  }

  private reserve(count: number): void {
    if (count * INSTANCE <= this.data.length) return;
    const grown = new Float32Array(Math.max(count, clamp((this.data.length / INSTANCE) * 2, 16, 65536)) * INSTANCE);
    grown.set(this.data);
    this.data = grown;
    // Disposing makes the backend drop the vertex layout that points at the old buffer; the next draw uploads anew.
    this.mesh.geometry.dispose();
    this.attach(this.mesh.geometry);
  }

  private shape(model: Model | Shape): InstancedBufferGeometry {
    const geometry = new InstancedBufferGeometry();
    if ("attributes" in model) {
      for (const [name, values] of Object.entries(model.attributes)) geometry.setAttribute(name, values);
      geometry.setIndex(model.index);
      this.attach(geometry);
      return geometry;
    }
    const vertices = new InterleavedBuffer(model.vertices, STRIDE);
    const field = (name: string, size: number, offset: number) => geometry.setAttribute(name, new InterleavedBufferAttribute(vertices, size, offset));
    field("position", 3, 0);
    field("normal", 3, 3);
    field("part", 4, 6);
    field("pivot", 3, 10);
    field("parentPivot", 3, 13);
    field("tint", 1, 16);
    geometry.setIndex(model.index);
    this.attach(geometry);
    return geometry;
  }

  private attach(geometry: InstancedBufferGeometry): void {
    this.buffer = new InstancedInterleavedBuffer(this.data, INSTANCE);
    this.buffer.setUsage(DynamicDrawUsage);
    for (let i = 0; i < 5; i++) geometry.setAttribute(`instance${i}`, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
  }
}
