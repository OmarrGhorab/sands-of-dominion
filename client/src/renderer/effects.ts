import {
  CustomBlending, DataArrayTexture, DoubleSide, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, RGBAFormat, SRGBColorSpace, type Node, type Scene,
} from "three/webgpu";
import { attribute, clamp, cos, exp, float, floor, Fn, fract, int, mix, sin, smoothstep, texture, uv, varying, vec2, vec3, vec4 } from "three/tsl";
import type { Atmosphere } from "./atmosphere";

/** The baked Bloodshot sheets, as layers of one texture. */
export const Sheet = { smoke: 0, dust: 1, fire: 2 } as const;
const FILES = ["smoke", "dust", "fire"];
const [COLUMNS, ROWS, FRAMES] = [8, 4, 32];
const STRIDE = 16;

export interface Puff {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  from: number; to: number;
  sheet: number;
  color: readonly [number, number, number];
  alpha: number;
}

/** Sprites that fly by formula: the CPU writes a puff once, the vertex shader moves it until it is gone. */
export class Particles {
  private readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data: Float32Array<ArrayBuffer>;
  private readonly sheets: DataArrayTexture;
  private next = 0;
  private from = Infinity;
  private to = 0;
  private latest = 0;

  constructor(private readonly scene: Scene, private readonly air: Atmosphere, private readonly capacity = 3000) {
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e6;
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    const plane = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.instanceCount = capacity;
    geometry.setIndex(plane.index);
    geometry.setAttribute("position", plane.getAttribute("position"));
    geometry.setAttribute("uv", plane.getAttribute("uv"));
    for (let i = 0; i < 4; i++) geometry.setAttribute(`puff${i}`, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
    this.sheets = new DataArrayTexture(new Uint8Array(1024 * 512 * 4 * 3), 1024, 512, 3);
    this.sheets.format = RGBAFormat;
    this.sheets.colorSpace = SRGBColorSpace;
    this.sheets.minFilter = LinearMipmapLinearFilter;
    this.sheets.magFilter = LinearFilter;
    this.sheets.generateMipmaps = true;
    this.mesh = new Mesh(geometry, this.material());
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  async load(): Promise<void> {
    const canvas = new OffscreenCanvas(1024, 512);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const data = this.sheets.image.data as Uint8Array;
    for (const [layer, file] of FILES.entries()) {
      const bitmap = await createImageBitmap(await (await fetch(`/sprites/${file}.webp`)).blob());
      context.clearRect(0, 0, 1024, 512);
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      data.set(context.getImageData(0, 0, 1024, 512).data, layer * 1024 * 512 * 4);
    }
    this.sheets.needsUpdate = true;
  }

  emit(puff: Puff): void {
    const at = this.next * STRIDE;
    const now = this.air.time.value;
    this.data.set([
      puff.x, puff.y, puff.z, now, puff.vx ?? 0, puff.vy ?? 0, puff.vz ?? 0, puff.life,
      puff.from, puff.to, Math.random(), puff.sheet, puff.color[0], puff.color[1], puff.color[2], puff.alpha,
    ], at);
    this.from = Math.min(this.from, at);
    this.to = Math.max(this.to, at + STRIDE);
    this.latest = Math.max(this.latest, now + puff.life);
    this.next = (this.next + 1) % this.capacity;
  }

  update(): void {
    // Until the sheets arrive a placeholder stands in for them, and every puff would be a solid square.
    this.mesh.visible = this.sheets.version > 0 && this.air.time.value < this.latest;
    if (this.to <= this.from) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(this.from, this.to - this.from);
    this.buffer.needsUpdate = true;
    this.from = Infinity;
    this.to = 0;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicNodeMaterial).dispose();
    this.sheets.dispose();
  }

  private material(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    // Premultiplied output lets glowing fire and covering smoke share one draw.
    Object.assign(material, { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    const [born, fly, look, tint] = [0, 1, 2, 3].map((i) => attribute<"vec4">(`puff${i}`, "vec4")) as unknown as Node<"vec4">[];
    const age = this.air.time.sub(born!.w);
    const life = age.div(fly!.w);
    const fire = look!.w.greaterThan(1.5);
    material.positionNode = Fn(() => {
      const t = clamp(life, 0, 1);
      // Air drags puffs to a stop; the wind then carries them.
      const slow = exp(age.mul(-1.4)).oneMinus().div(1.4);
      const center = born!.xyz.add(fly!.xyz.mul(slow)).add(vec3(0.55, 0, 0.25).mul(age).mul(this.air.wind).mul(fire.select(0.1, 0.9)));
      const size = mix(look!.x, look!.y, t.mul(t.oneMinus().add(1))).mul(fire.select(1, 2.3)).mul(life.lessThan(1).and(age.greaterThanEqual(0)).select(1, 0));
      const spin = fire.select(float(0), look!.z.sub(0.5).mul(1.2));
      const corner = attribute<"vec3">("position", "vec3").xy.toVar();
      // Smoke and dust fill only the lower middle of their cells: center and enlarge them, and stand fire on its base.
      corner.assign(corner.add(vec2(0, fire.select(0.42, 0.28))));
      const turned = vec2(corner.x.mul(cos(spin)).sub(corner.y.mul(sin(spin))), corner.x.mul(sin(spin)).add(corner.y.mul(cos(spin))));
      return center.add(this.air.right.mul(turned.x.mul(size))).add(this.air.up.mul(turned.y.mul(size)));
    })();
    const vLife = varying(life) as unknown as Node<"float">;
    const vLook = varying(look!) as unknown as Node<"vec4">;
    const vTint = varying(tint!) as unknown as Node<"vec4">;
    const isFire = vLook.w.greaterThan(1.5);
    const frame = isFire.select(fract(vLife.mul(1.4).add(vLook.z)), clamp(vLife.mul(0.55).add(0.42), 0, 0.98)).mul(FRAMES);
    const sample = (index: Node<"float">) => {
      const cell = index.mod(FRAMES);
      const at = vec2(cell.mod(COLUMNS), floor(cell.div(COLUMNS))).add(vec2(uv().x, uv().y.oneMinus()).mul(0.98).add(0.01));
      return texture(this.sheets, at.div(vec2(COLUMNS, ROWS))).depth(int(vLook.w.add(0.5))) as unknown as Node<"vec4">;
    };
    const first = floor(frame) as unknown as Node<"float">;
    const texel = mix(sample(first), sample(first.add(1) as unknown as Node<"float">), fract(frame));
    const out = smoothstep(1, isFire.select(0.6, 0.35), vLife).mul(smoothstep(0, 0.08, vLife));
    // The solver's floor cut the puffs flat; feather that edge.
    const feather = isFire.select(1, smoothstep(0.03, 0.17, uv().y));
    const alpha = texel.a.mul(out).mul(vTint.a).mul(feather);
    const sunny = mix(0.72, 1.22, smoothstep(0.75, 0.3, uv().x).mul(smoothstep(0, 0.6, uv().y)));
    const body = isFire.select(texel.rgb.mul(vec3(4.6, 2.3, 1.2)), this.air.darken(vTint.rgb.mul(sunny).mul(texel.r.mul(0.5).add(0.5)) as unknown as Node<"vec3">));
    const seen = smoothstep(0.55, 0.95, this.air.sight());
    material.fragmentNode = vec4(body.mul(alpha), alpha.mul(isFire.select(0.35, 1))).mul(seen) as unknown as Node<"vec4">;
    return material;
  }
}
