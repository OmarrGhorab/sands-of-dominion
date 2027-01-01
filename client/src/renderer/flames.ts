import {
  BufferAttribute, CustomBlending, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshBasicNodeMaterial, OneFactor, OneMinusSrcAlphaFactor,
  SRGBColorSpace, Texture, type Node, type Scene,
} from "three/webgpu";
import { attribute, cross, floor, fract, length, mix, normalize, sin, smoothstep, texture, varying, vec2, vec3, vec4 } from "three/tsl";
import type { Atmosphere } from "./atmosphere";
import type { Shape } from "./batch";
import { Quads } from "./quads";

type F = Node<"float">;
type V3 = Node<"vec3">;
type V4 = Node<"vec4">;

/** The sheet that `studio/characters/fire.py` computes: its cells, its speed, and the metres of air each cell shows. */
const [COLUMNS, ROWS, FRAMES, RATE] = [8, 4, 32, 24];
const [WIDE, HIGH, BELOW] = [0.34, 0.68, 0.09];
/** Larger than life, like the people who carry them. */
const SIZE = 1.6;
/** Light of burning tow, linear. */
export const FIRELIGHT = [1, 0.4, 0.1] as const;

/** Small flames on wicks: on the arrow in an archer's hand, and on arrows in the air. */
export class Flames {
  private readonly sheet = new Texture();
  private readonly loose: Quads;

  constructor(scene: Scene, private readonly air: Atmosphere) {
    this.sheet.colorSpace = SRGBColorSpace;
    this.sheet.flipY = false;
    this.sheet.generateMipmaps = true;
    this.sheet.minFilter = LinearMipmapLinearFilter;
    this.sheet.magFilter = LinearFilter;
    const [place, way] = [0, 1].map((i) => attribute<"vec4">(`quad${i}`, "vec4")) as unknown as [V4, V4];
    this.loose = new Quads(scene, this.material(place.xyz as unknown as V3, way.xyz as unknown as V3, place.w as unknown as F, way.w as unknown as F), 6);
  }

  async load(): Promise<void> {
    const response = await fetch("/sprites/flame.webp");
    if (!response.ok) throw new Error(`flame.webp: ${response.status}`);
    this.sheet.image = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    this.sheet.needsUpdate = true;
  }

  begin(): void {
    this.loose.begin();
  }

  /** A flame at a place, blown towards `way`, which is longer the harder the wind. */
  push(x: number, y: number, z: number, way: readonly [number, number, number], size: number, seed: number): void {
    this.loose.push(x, y, z, size, ...way, seed, 0, 0, 0, 0, 0, 0, 0, 0);
  }

  end(): void {
    this.loose.end();
  }

  dispose(): void {
    this.loose.dispose();
    this.sheet.dispose();
  }

  /** Stands a flame on `wick`. Hot gas rises by itself, `wind` is what bends it. */
  material(wick: V3, wind: V3, size: F, seed: F): MeshBasicNodeMaterial {
    const { air } = this;
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    // Premultiplied: what shines is added, and the soot hides a little of what is behind.
    Object.assign(material, { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    const corner = attribute<"vec3">("position", "vec3").xy;
    const sway = vec3(sin(air.time.mul(2.3).add(seed.mul(30))).mul(0.1).add(0.16), 0, sin(air.time.mul(3.1).add(seed.mul(50))).mul(0.08)).mul(air.wind);
    // Seen from above a flame would be short, so it leans to the picture's own up.
    const rise = mix(vec3(0, 1, 0), air.up, 0.45).add(wind).add(sway);
    const strong = length(rise);
    const along = rise.div(strong);
    const side = normalize(cross(along, air.toCamera));
    const scale = size.mul(SIZE);
    material.positionNode = wick
      .add(side.mul(corner.x.mul(0.5 * WIDE)).mul(scale))
      .add(along.mul(corner.y.mul(0.5).add(0.5).mul(HIGH).sub(BELOW)).mul(scale).mul(strong.clamp(0.9, 1.5)))
      .add(air.toCamera.mul(0.06)) as unknown as V3;

    const vSeed = varying(seed) as unknown as F;
    const at = varying(corner.mul(0.5).add(0.5)) as unknown as Node<"vec2">;
    const moment = air.time.mul(RATE).add(vSeed.mul(FRAMES * 7));
    const first = floor(moment);
    const cell = (index: Node) => {
      const n = (index as F).mod(FRAMES);
      const place = vec2(n.mod(COLUMNS), floor(n.div(COLUMNS))).add(vec2(at.x, at.y.oneMinus()).mul(0.98).add(0.01));
      const texel = texture(this.sheet, place.div(vec2(COLUMNS, ROWS))) as unknown as V4;
      return vec4(texel.rgb.mul(texel.a), texel.a);
    };
    const flame = mix(cell(first), cell(first.add(1)), fract(moment));
    // A little of its light hangs in the air around it.
    const away = length(vec2(at.x.sub(0.5).mul(WIDE / HIGH), at.y.sub(0.36)).mul(vec2(1, 0.75)));
    const halo = smoothstep(0.25, 0, away).pow(2).mul(0.1);
    const seen = smoothstep(0.55, 0.95, air.sight());
    // Against sunlit sand a flame is hardly brighter than what is behind it. Its color has to tell it apart.
    const light = flame.rgb.mul(vec3(2.3, 1.05, 0.4)).add(vec3(...FIRELIGHT).mul(halo));
    material.fragmentNode = vec4(light, flame.a.mul(0.92)).mul(seen) as unknown as V4;
    return material;
  }
}

/** The flat piece a flame is drawn on. */
export const FLAME_SHAPE: () => Shape = () => ({
  attributes: { position: new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3) },
  index: new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1),
});
