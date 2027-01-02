import {
  Color, DataTexture, LinearFilter, NoColorSpace, RenderTarget, RGFormat, UnsignedByteType, Vector3, type Camera,
  type DataArrayTexture, type Mesh, type Node,
} from "three/webgpu";
import {
  cameraViewMatrix, dot, max, mix, output, positionWorld, pow, reflect, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4,
} from "three/tsl";
import type { View } from "../game/view";
import { createDetail, Layer } from "./detail";
import { TILE } from "./scale";

const FOG_SECONDS = 0.5;
/** Pixels along one side of the picture of firelight. */
export const LIGHT_MAP = 256;
/** What is left of a color by moonlight and by a fire next to it. The moon is brighter here than in any desert: people have to play by it. */
const MOON = [0.25, 0.38, 0.7] as const;
const FIRE = [1, 0.62, 0.27] as const;

/** What every material shares: clock, wind, detail textures, fog of war, haze, cloud shadows and the season. */
export class Atmosphere {
  readonly detail: DataArrayTexture = createDetail();
  readonly time = uniform(0);
  readonly wind = uniform(1);
  /** Scene-wide multiplier for season and weather. */
  readonly grade = uniform(new Color(1, 1, 1));
  readonly haze = uniform(new Color("#E9C794"));
  readonly hazeAmount = uniform(0.3);
  readonly clouds = uniform(0.16);
  /** 1 for the ground to show green, less in a dry season. */
  readonly lushness = uniform(1);
  readonly wetness = uniform(0);
  /** 1 while flying sand hides everything nobody is near to. */
  readonly dust = uniform(0);
  /** 1 while the map is photographed from above: no clouds, haze or fog of war, and no overlay on the ground. */
  readonly aloft = uniform(0);
  /** 0 by day, 1 when the last light is gone. */
  readonly night = uniform(0);
  /** Firelight on the land around the camera, the corner of that picture in metres, and one over its side. */
  readonly fires = new RenderTarget(LIGHT_MAP, LIGHT_MAP, { depthBuffer: false });
  readonly firesAt = uniform(new Vector3(0, 0, 1));
  /** The camera's axes, for everything that turns to face it. */
  readonly right = uniform(new Vector3(1, 0, 0));
  readonly up = uniform(new Vector3(0, 1, 0));
  readonly toCamera = uniform(new Vector3(0, 0, 1));
  /** Behind everything. The game's own camera never sees it. */
  readonly sky: Node<"vec3"> | undefined = undefined;
  private readonly fogMap: DataTexture;
  private readonly fogBytes: Uint8Array<ArrayBuffer>;
  private readonly fogWords: Int32Array;
  private readonly fogBlend = uniform(1);
  private readonly mapMetres: number;

  constructor(readonly size: number) {
    this.mapMetres = size * TILE;
    this.fogBytes = new Uint8Array(size * size * 2);
    this.fogWords = new Int32Array((size * size + 15) >> 4).fill(-1);
    this.fogMap = new DataTexture(this.fogBytes, size, size, RGFormat, UnsignedByteType);
    this.fogMap.minFilter = this.fogMap.magFilter = LinearFilter;
    this.fogMap.colorSpace = NoColorSpace;
    this.fogMap.needsUpdate = true;
  }

  /** Starts a fade to the fog in a view. Red is where the fade goes, green where it started. */
  setFog(view: View, immediate: boolean): void {
    const words = view.words.subarray(view.fog.start, view.fog.start + view.fog.count);
    if (!immediate && this.fogBlend.value < 1) return;
    if (words.length === 0 || words.every((word, i) => word === this.fogWords[i])) return;
    this.fogWords.set(words);
    const tiles = this.size * this.size;
    for (let i = 0; i < tiles; i++) {
      const target = Math.min(255, ((words[i >> 4]! >>> ((i & 15) * 2)) & 3) * 128);
      this.fogBytes[i * 2 + 1] = immediate ? target : this.fogBytes[i * 2]!;
      this.fogBytes[i * 2] = target;
    }
    this.fogBlend.value = immediate ? 1 : 0;
    this.fogMap.needsUpdate = true;
  }

  advance(seconds: number, camera: Camera): void {
    camera.matrixWorld.extractBasis(this.right.value, this.up.value, this.toCamera.value);
    this.time.value += seconds;
    this.fogBlend.value = Math.min(1, this.fogBlend.value + seconds / FOG_SECONDS);
  }

  layer(uv: Node<"vec2">, layer: number | Node<"int">): Node<"vec4"> {
    return texture(this.detail, uv).depth(layer as Node<"int">) as unknown as Node<"vec4">;
  }

  /** Metres past the border of the map, negative on it. */
  past(): Node<"float"> {
    const { x, z } = positionWorld;
    return max(max(x.negate(), x.sub(this.mapMetres)), max(z.negate(), z.sub(this.mapMetres))) as unknown as Node<"float">;
  }

  /** 0 hidden, 0.5 explored, 1 in sight. Nobody sees past the border. */
  sight(): Node<"float"> {
    const at = positionWorld.xz.div(this.mapMetres);
    const ragged = this.layer(positionWorld.xz.mul(0.04), Layer.cloud).rg.sub(0.5).mul(2.2 / this.size);
    const fog = texture(this.fogMap, at.add(ragged));
    return mix(fog.g, fog.r, this.fogBlend).mul(smoothstep(3, 0, this.past())) as unknown as Node<"float">;
  }

  /** How brightly torches burn: not by day, and not in the rain. */
  get torches(): number {
    return Math.min(1, this.night.value * 4) * Math.max(0, 1 - this.wetness.value * 1.5);
  }

  /** Turns a color of the day into the same place at night, by the moon and whatever burns near it. */
  darken(color: Node<"vec3">): Node<"vec3"> {
    const fire = texture(this.fires.texture, positionWorld.xz.sub(this.firesAt.xy).mul(this.firesAt.z)).r;
    return mix(color, this.moonlit(color).add(color.mul(vec3(...FIRE)).mul(fire)), this.night) as unknown as Node<"vec3">;
  }

  private moonlit(color: Node<"vec3">): Node<"vec3"> {
    return mix(vec3(dot(color, vec3(0.3, 0.55, 0.15))), color, 0.4).mul(vec3(...MOON)) as unknown as Node<"vec3">;
  }

  /** What lies beyond the end of the land, for who can look that far. */
  around(): Mesh | undefined { return undefined; }

  /** A lit surface in the season, the weather and the shadows of clouds. */
  protected shaded(): Node<"vec3"> {
    const drift = positionWorld.xz.mul(0.006).add(vec2(this.time.mul(0.0035), this.time.mul(0.0014)));
    const cloud = smoothstep(0.5, 0.66, this.layer(drift, Layer.cloud).r).mul(this.clouds);
    return output.rgb.mul(this.grade).mul(vec3(1).sub(cloud.mul(vec3(1, 0.92, 0.78)))) as unknown as Node<"vec3">;
  }

  /** The last step of every lit material. */
  finish(): Node<"vec4"> {
    let color = this.shaded();
    const far = smoothstep(0.45, 1.1, screenUV.y.oneMinus()).mul(this.hazeAmount);
    color = mix(color, this.haze, far) as unknown as Node<"vec3">;
    color = this.darken(color);
    return vec4(mix(this.veil(color), output.rgb.mul(this.grade), this.aloft), output.a) as unknown as Node<"vec4">;
  }

  /** What polished metal shows of the world: sand below, haze at the horizon, blue above and the glare around the sun. */
  mirror(normal: Node<"vec3">, rough: Node<"float">): Node<"vec3"> {
    const way = reflect(this.toCamera.negate(), normal).toVar();
    const blur = rough.mul(0.8).add(0.05);
    const sky = mix(vec3(0.72, 0.62, 0.48), vec3(0.17, 0.27, 0.48), smoothstep(0, 0.9, way.y));
    const sand = mix(vec3(0.3, 0.23, 0.155), vec3(0.11, 0.08, 0.055), smoothstep(0, -0.9, way.y));
    const glare = pow(max(dot(way, vec3(SUN.x, SUN.y, SUN.z)), 0), mix(30, 4, rough)).mul(0.8);
    return mix(sand, sky, smoothstep(blur.negate(), blur, way.y)).add(vec3(1, 0.84, 0.6).mul(glare)) as unknown as Node<"vec3">;
  }

  /** Fog of war. The land itself is no secret, only what moves and stands on it: out of sight it fades, unexplored a little more. */
  veil(color: Node<"vec3">): Node<"vec3"> {
    const sight = this.sight();
    const ink = dot(color, vec3(0.3, 0.55, 0.15));
    // The night has already taken its share.
    const memory = mix(vec3(ink), color, 0.8).mul(mix(vec3(0.76, 0.75, 0.7), vec3(0.82), this.night));
    const unknown = mix(vec3(ink), color, 0.7).mul(mix(vec3(0.57, 0.57, 0.53), vec3(0.72), this.night));
    const known = mix(unknown, memory, smoothstep(0.06, 0.44, sight));
    // In a storm that blinds people, sand drives over whatever they can't see.
    const drift = positionWorld.xz.mul(0.02).sub(vec2(this.time.mul(0.2), this.time.mul(0.09)));
    const swirl = this.layer(drift, Layer.cloud).rg.dot(vec2(0.55, 0.45));
    const sand = this.haze.mul(swirl.mul(0.55).add(0.42)) as unknown as Node<"vec3">;
    const buried = mix(known, mix(sand, this.moonlit(sand), this.night), this.dust.mul(swirl.mul(0.5).add(0.5))) as unknown as Node<"vec3">;
    return mix(buried, color, smoothstep(0.55, 0.95, sight)) as unknown as Node<"vec3">;
  }

  dispose(): void {
    this.detail.dispose();
    this.fogMap.dispose();
    this.fires.dispose();
  }
}

export const toViewNormal = (world: Node<"vec3">): Node<"vec3"> => cameraViewMatrix.transformDirection(world) as unknown as Node<"vec3">;
export const SUN = new Vector3(-0.62, 0.62, 0.42).normalize();
