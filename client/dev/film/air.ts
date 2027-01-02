import { Color, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Node, type Scene } from "three/webgpu";
import { cameraPosition, dot, exp, float, max, mix, mx_fractal_noise_float, normalize, output, positionWorld, positionWorldDirection, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { Atmosphere, SUN } from "../../src/renderer/atmosphere";

type F = Node<"float">;
type V3 = Node<"vec3">;

/** Light of a time of day. Colors are linear multiples of paint. */
export interface Light { sun: string; strength: number; /** Degrees above the horizon, and around it from east over south. */ height: number; turn: number; sky: string; ground: string; fill: number; haze: string; zenith: string; density: number; exposure: number }

export const LIGHTS = {
  dawn: { sun: "#FFB878", strength: 5.6, height: 14, turn: 160, sky: "#93AEE0", ground: "#B98A5C", fill: 0.85, haze: "#F0B582", zenith: "#35599A", density: 0.0024, exposure: 1.0 },
  noon: { sun: "#FFE2B4", strength: 4.6, height: 42, turn: 140, sky: "#A9C4E6", ground: "#C48F52", fill: 1.4, haze: "#E8D2AE", zenith: "#3F78BE", density: 0.0028, exposure: 1.0 },
  dusk: { sun: "#FFA262", strength: 5.4, height: 9, turn: 165, sky: "#6E86CC", ground: "#8A6248", fill: 0.75, haze: "#E38D55", zenith: "#1F3470", density: 0.0030, exposure: 1.0 },
  night: { sun: "#8FB0FF", strength: 0.9, height: 34, turn: 220, sky: "#3A4E86", ground: "#2A2A3A", fill: 0.55, haze: "#26345C", zenith: "#070C1C", density: 0.006, exposure: 1.25 },
} satisfies Record<string, Light>;

const haze = uniform(new Color());
const zenith = uniform(new Color());
const glare = uniform(new Color());
const density = uniform(0.004);

/** The color of the air towards `way`: bright at the horizon, more so around the sun. */
function heaven(way: V3): V3 {
  const up = max(way.y, 0) as unknown as F;
  const toSun = max(dot(way, vec3(SUN.x, SUN.y, SUN.z)), 0) as unknown as F;
  const base = mix(haze, zenith, pow(smoothstep(0, 0.75, up), 0.6));
  return base.add(glare.mul(pow(toSun, 6).mul(0.28).add(pow(toSun, 90).mul(0.9)))) as unknown as V3;
}

/** The game fades the top of the screen; a lens that sees the horizon needs air that thickens with distance. */
export function install(light: Light, scene: Scene): void {
  const [h, t] = [light.height * Math.PI / 180, light.turn * Math.PI / 180];
  SUN.set(Math.cos(h) * Math.cos(t), Math.sin(h), Math.cos(h) * Math.sin(t));
  haze.value.set(light.haze);
  zenith.value.set(light.zenith);
  glare.value.set(light.sun);
  density.value = light.density;
  Atmosphere.prototype.finish = function finish(this: Atmosphere) {
    const away = positionWorld.sub(cameraPosition);
    const thick = float(1).sub(exp(away.length().mul(density).negate().mul(exp(positionWorld.y.mul(-0.018)))));
    const way = normalize(away) as unknown as V3;
    return vec4(mix(output.rgb.mul(this.grade), heaven(vec3(way.x, way.y.max(0.01), way.z) as unknown as V3), thick), output.a) as unknown as Node<"vec4">;
  };
  const way = positionWorldDirection as unknown as V3;
  const streaks = mx_fractal_noise_float(vec3(way.x.div(way.y.add(0.12)).mul(1.4), way.z.div(way.y.add(0.12)).mul(3.1), 3.7), 5) as unknown as F;
  const cloud = smoothstep(0.05, 0.75, streaks).mul(smoothstep(0.02, 0.2, way.y)).mul(0.5);
  scene.backgroundNode = mix(heaven(way), mix(haze, glare, 0.45).mul(1.15), cloud) as unknown as Node;
  scene.add(farLand());
}

/** Dunes beyond the edge of the map, so that the land does not end. */
function farLand(): Mesh {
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
  const away = positionWorld.sub(cameraPosition);
  const thick = float(1).sub(exp(away.length().mul(density).negate()));
  const way = normalize(away) as unknown as V3;
  material.colorNode = vec4(mix(vec3(0.42, 0.26, 0.13), heaven(vec3(way.x, way.y.max(0.01), way.z) as unknown as V3), thick), 1);
  const land = new Mesh(geometry, material);
  land.matrixAutoUpdate = true;
  return land;
}
