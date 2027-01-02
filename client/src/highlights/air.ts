import { Color, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Node } from "three/webgpu";
import { cameraPosition, dot, exp, float, fract, length, max, mix, mx_cell_noise_float, normalize, output, positionWorld, positionWorldDirection, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { Atmosphere, SUN } from "../renderer/atmosphere";

type F = Node<"float">;
type V3 = Node<"vec3">;

/** What the air is made of when a lens looks through it. */
export interface Tones {
  /** Colors at the horizon, overhead and around the sun. */
  haze: V3; zenith: V3; glare: V3;
  /** Direction of the sun. */
  toward: V3;
  density: F;
  /** Color of the sand beyond the map. */
  sand: V3;
}

/** The color of the air towards `way`: bright at the horizon, more so around the sun. */
export function heaven(way: V3, { haze, zenith, glare, toward }: Tones): V3 {
  const up = max(way.y, 0) as unknown as F;
  const toSun = max(dot(way, toward), 0) as unknown as F;
  const base = mix(haze, zenith, pow(smoothstep(0, 0.75, up), 0.6));
  return base.add(glare.mul(pow(toSun, 6).mul(0.28).add(pow(toSun, 90).mul(0.9)))) as unknown as V3;
}

/** One star in some cells of a grid on the sky, each with a brightness of its own. */
export function starlight(way: V3): F {
  const grid = way.div(max(max(way.x.abs(), way.y.abs()), way.z.abs())).mul(64) as unknown as V3;
  const luck = mx_cell_noise_float(grid) as unknown as F;
  return smoothstep(0.2, 0.02, length(fract(grid).sub(0.5))).mul(smoothstep(0.55, 1, luck).pow(3)).mul(2.2).mul(smoothstep(0.03, 0.35, way.y)) as unknown as F;
}

/** The same for what stands in front of it, seen from `away` metres. */
const behind = (away: V3, tones: Tones): V3 => {
  const way = normalize(away) as unknown as V3;
  return heaven(vec3(way.x, way.y.max(0.01), way.z) as unknown as V3, tones);
};

/** What something at this place looks like through the air, which lies thicker in the valleys. */
export function through(color: V3, tones: Tones): V3 {
  const away = positionWorld.sub(cameraPosition) as unknown as V3;
  const thick = float(1).sub(exp(away.length().mul(tones.density).negate().mul(exp(positionWorld.y.mul(-0.018)))));
  return mix(color, behind(away, tones), thick) as unknown as V3;
}

/** Dunes beyond the edge of the map, so that the land does not end. */
export function farLand(tones: Tones): Mesh {
  const material = new MeshBasicNodeMaterial();
  const geometry = new PlaneGeometry(5200, 5200, 260, 260).rotateX(-Math.PI / 2);
  const spot = geometry.getAttribute("position");
  for (let i = 0; i < spot.count; i++) {
    const [x, z] = [spot.getX(i), spot.getZ(i)];
    const out = Math.max(0, Math.hypot(x, z) - 190);
    const wave = (Math.sin(x * 0.011 + Math.sin(z * 0.006) * 2.2) + Math.sin(z * 0.013 + x * 0.004) + Math.sin((x - z) * 0.0047 + 1.3) * 1.6) / 3.6 + 0.35;
    spot.setY(i, -1.2 + Math.min(1, out / 420) * Math.max(0, wave) * 70);
  }
  geometry.computeVertexNormals();
  const away = positionWorld.sub(cameraPosition) as unknown as V3;
  const thick = float(1).sub(exp(away.length().mul(tones.density).negate()));
  material.colorNode = vec4(mix(tones.sand, behind(away, tones), thick), 1);
  return new Mesh(geometry, material);
}

/**
 * The air of a match seen through a lens instead of from above. The game hides the far end of the land behind a veil at the top
 * of the screen; a lens sees the horizon, so the air thickens with distance and there is a sky. Light, season and weather are
 * those of the match.
 */
export class LensAir extends Atmosphere {
  private readonly tones: Tones;
  override readonly sky: V3;

  constructor(size: number) {
    super(size);
    const grade = this.grade;
    const thickness = this.hazeAmount as unknown as F;
    const dim = (left: readonly [number, number, number]): F => mix(vec3(1), vec3(...left), this.night) as unknown as F;
    // Dust in the air is sand by day, and blue by the moon.
    const haze = mix(this.haze.mul(grade as unknown as F).mul(0.92), vec3(0.03, 0.05, 0.11), this.night) as unknown as V3;
    this.tones = {
      haze,
      zenith: mix(uniform(new Color("#3A69B0")), haze, smoothstep(0.1, 0.8, thickness)).mul(grade as unknown as F).mul(dim([0.03, 0.04, 0.1])) as unknown as V3,
      glare: uniform(new Color("#FFD29A")).mul(grade as unknown as F).mul(thickness.oneMinus()).mul(this.night.oneMinus()) as unknown as V3,
      toward: uniform(SUN) as unknown as V3,
      density: thickness.mul(thickness).mul(0.03).add(0.0016) as unknown as F,
      sand: vec3(0.42, 0.26, 0.13).mul(grade as unknown as F).mul(dim([0.2, 0.3, 0.55])) as unknown as V3,
    };
    const way = positionWorldDirection as unknown as V3;
    this.sky = heaven(way, this.tones).add(starlight(way).mul(this.night).mul(thickness.oneMinus())) as unknown as V3;
  }

  override finish(): Node<"vec4"> {
    return vec4(through(this.darken(this.shaded()), this.tones), output.a) as unknown as Node<"vec4">;
  }

  /** What lies around the map. */
  override around(): Mesh {
    const land = farLand(this.tones);
    const middle = this.size;
    land.position.set(middle, 0, middle);
    return land;
  }
}
