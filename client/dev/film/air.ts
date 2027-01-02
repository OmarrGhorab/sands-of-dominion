import { Color, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type DirectionalLight, type HemisphereLight, type Node, type Scene } from "three/webgpu";
import { cameraPosition, dot, exp, float, fract, length, max, mix, mx_cell_noise_float, mx_fractal_noise_float, normalize, output, positionWorld, positionWorldDirection, pow, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import { Atmosphere, SUN } from "../../src/renderer/atmosphere";

type F = Node<"float">;
type V3 = Node<"vec3">;

/** Light of a time of day. Colors are linear multiples of paint. */
export interface Light {
  sun: string; strength: number;
  /** Degrees above the horizon, and around it from east over south. */
  height: number; turn: number;
  sky: string; ground: string; fill: number; haze: string; zenith: string; density: number; exposure: number;
  /** How bright the stars are, and how much light smoke and dust catch. */
  stars: number; smoke: number;
}

export const LIGHTS = {
  /** Half an hour before the sun: everything is a shape against the glow. */
  first: { sun: "#FF9A5C", strength: 1.5, height: 3, turn: 200, sky: "#5C74B8", ground: "#4A3A3C", fill: 0.5, haze: "#C9805A", zenith: "#16244F", density: 0.0032, exposure: 1.05, stars: 0.35, smoke: 0.4 },
  dawn: { sun: "#FFB878", strength: 5.6, height: 14, turn: 160, sky: "#93AEE0", ground: "#B98A5C", fill: 0.85, haze: "#F0B582", zenith: "#35599A", density: 0.0024, exposure: 1, stars: 0, smoke: 1 },
  morning: { sun: "#FFD29A", strength: 5.2, height: 27, turn: 150, sky: "#9DBBE6", ground: "#C08E56", fill: 1.1, haze: "#EDCB9E", zenith: "#3A69B0", density: 0.0024, exposure: 1, stars: 0, smoke: 1 },
  noon: { sun: "#FFDDA8", strength: 5.2, height: 40, turn: 130, sky: "#9DBCEA", ground: "#C48F52", fill: 1.15, haze: "#D6C6AC", zenith: "#3468B8", density: 0.0009, exposure: 1, stars: 0, smoke: 1 },
  late: { sun: "#FFC07A", strength: 5.6, height: 20, turn: 25, sky: "#8FA9DC", ground: "#B5804E", fill: 0.95, haze: "#F0BC84", zenith: "#3A5CA0", density: 0.0026, exposure: 1, stars: 0, smoke: 0.95 },
  dusk: { sun: "#FFA262", strength: 5.4, height: 9, turn: 165, sky: "#6E86CC", ground: "#8A6248", fill: 0.75, haze: "#E38D55", zenith: "#1F3470", density: 0.003, exposure: 1, stars: 0, smoke: 0.75 },
  /** Dusk for the battle: shadows stay blue, so that fire and steel stand out. */
  battle: { sun: "#FFAA6C", strength: 5.2, height: 10, turn: 165, sky: "#7690E0", ground: "#7A5A4A", fill: 1, haze: "#CF8860", zenith: "#22376F", density: 0.0017, exposure: 1, stars: 0, smoke: 0.7 },
  ember: { sun: "#FF8A58", strength: 2.6, height: 5, turn: 165, sky: "#5066B8", ground: "#4A3C44", fill: 0.62, haze: "#8A5256", zenith: "#0F1A44", density: 0.0026, exposure: 1.1, stars: 0.25, smoke: 0.4 },
  night: { sun: "#9DB8FF", strength: 1.15, height: 38, turn: 222, sky: "#3A4E86", ground: "#262838", fill: 0.5, haze: "#1E2B52", zenith: "#050917", density: 0.0042, exposure: 1.25, stars: 1, smoke: 0.1 },
} satisfies Record<string, Light>;

/** The light on its way from one time of day to another. */
export function between(a: Light, b: Light, t: number): Light {
  const mixed = { ...a } as Record<string, string | number>;
  for (const [key, from] of Object.entries(a)) {
    const to = (b as unknown as Record<string, string | number>)[key]!;
    mixed[key] = typeof from === "number" ? from + ((to as number) - from) * t : `#${new Color(from).lerp(new Color(to), t).getHexString()}`;
  }
  return mixed as unknown as Light;
}

const haze = uniform(new Color());
const zenith = uniform(new Color());
const glare = uniform(new Color());
const density = uniform(0.004);
const stars = uniform(0);
const toward = uniform(SUN);
/** Color of the sand beyond the map, which no lamp reaches. */
const sand = uniform(new Color());

/** The color of the air towards `way`: bright at the horizon, more so around the sun. */
function heaven(way: V3): V3 {
  const up = max(way.y, 0) as unknown as F;
  const toSun = max(dot(way, toward), 0) as unknown as F;
  const base = mix(haze, zenith, pow(smoothstep(0, 0.75, up), 0.6));
  return base.add(glare.mul(pow(toSun, 6).mul(0.28).add(pow(toSun, 90).mul(0.9)))) as unknown as V3;
}

/** Puts the sun where the light has it and mixes the colors of the air. */
export function shine(light: Light, sun: DirectionalLight, sky: HemisphereLight): void {
  const [h, t] = [light.height * Math.PI / 180, light.turn * Math.PI / 180];
  SUN.set(Math.cos(h) * Math.cos(t), Math.sin(h), Math.cos(h) * Math.sin(t));
  haze.value.set(light.haze);
  zenith.value.set(light.zenith);
  glare.value.set(light.sun).multiplyScalar(Math.min(1, light.strength / 3));
  density.value = light.density;
  stars.value = light.stars;
  sand.value.setRGB(0.42, 0.26, 0.13).multiplyScalar(light.smoke).lerp(new Color(light.haze).multiplyScalar(light.smoke), 0.25);
  sun.color.set(light.sun);
  sun.intensity = light.strength;
  sky.color.set(light.sky);
  sky.groundColor.set(light.ground);
  sky.intensity = light.fill;
}

/** The game fades the top of the screen; a lens that sees the horizon needs air that thickens with distance. */
export function install(scene: Scene): void {
  Atmosphere.prototype.finish = function finish(this: Atmosphere) {
    const away = positionWorld.sub(cameraPosition);
    const thick = float(1).sub(exp(away.length().mul(density).negate().mul(exp(positionWorld.y.mul(-0.018)))));
    const way = normalize(away) as unknown as V3;
    return vec4(mix(output.rgb.mul(this.grade), heaven(vec3(way.x, way.y.max(0.01), way.z) as unknown as V3), thick), output.a) as unknown as Node<"vec4">;
  };
  const way = positionWorldDirection as unknown as V3;
  const streaks = mx_fractal_noise_float(vec3(way.x.div(way.y.add(0.12)).mul(1.4), way.z.div(way.y.add(0.12)).mul(3.1), 3.7), 5) as unknown as F;
  const cloud = smoothstep(0.05, 0.75, streaks).mul(smoothstep(0.02, 0.2, way.y)).mul(0.5);
  // One star in some cells of a grid on the sky, each with a brightness of its own.
  const grid = way.div(max(max(way.x.abs(), way.y.abs()), way.z.abs())).mul(64) as unknown as V3;
  const luck = mx_cell_noise_float(grid) as unknown as F;
  const spark = smoothstep(0.2, 0.02, length(fract(grid).sub(0.5))).mul(smoothstep(0.55, 1, luck).pow(3)).mul(2.2).mul(smoothstep(0.03, 0.35, way.y)).mul(stars);
  scene.backgroundNode = mix(heaven(way).add(spark), mix(haze, glare, 0.45).mul(1.15), cloud.mul(stars.mul(0.7).oneMinus())) as unknown as Node;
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
  material.colorNode = vec4(mix(sand, heaven(vec3(way.x, way.y.max(0.01), way.z) as unknown as V3), thick), 1);
  const land = new Mesh(geometry, material);
  land.matrixAutoUpdate = true;
  return land;
}
