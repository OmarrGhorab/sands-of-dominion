import { Color, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Node } from "three/webgpu";
import { cross, float, fract, hash, instanceIndex, mix, normalize, positionGeometry, smoothstep, uniform, varying, vec3 } from "three/tsl";
import { Season } from "../generated/interface";
import type { Particles } from "./effects";
import { gust } from "./emitters";
import type { Stage } from "./stage";

const Kind = { clear: 0, rain: 1, sandstorm: 2, drought: 3 } as const;
const STREAKS = 2600;

interface Mood { grade: string; haze: string; hazeAmount: number; clouds: number; lush: number; wet: number; wind: number; streaks: number; dust: number }
const SEASONS: Record<number, Partial<Mood>> = {
  [Season.spring]: {},
  [Season.summer]: { grade: "#FFF8EA", lush: 0.82, clouds: 0.08 },
  [Season.autumn]: { grade: "#FFF0DD", lush: 0.88, clouds: 0.2 },
  [Season.winter]: { grade: "#ECF1FF", haze: "#CFC8BC", lush: 0.94, clouds: 0.26 },
};
const WEATHERS: Record<number, Partial<Mood>> = {
  [Kind.clear]: {},
  [Kind.rain]: { grade: "#BCC6CC", haze: "#8F9A9F", hazeAmount: 0.42, clouds: 0.34, wet: 1, wind: 1.5, streaks: 1 },
  [Kind.sandstorm]: { grade: "#EFCB9A", haze: "#D9A868", hazeAmount: 0.72, clouds: 0.3, wind: 2.8, streaks: 1 },
  [Kind.drought]: { grade: "#FFEFD2", lush: 0.45, hazeAmount: 0.4 },
};
/** A storm people can hide in looks the part: thicker, and land out of sight is gone. */
const BLINDING: Partial<Mood> = { hazeAmount: 0.82, dust: 1 };
const CALM: Mood = { grade: "#FFFFFF", haze: "#F0C98E", hazeAmount: 0.13, clouds: 0.15, lush: 1, wet: 0, wind: 1, streaks: 0, dust: 0 };
/** So many seconds ahead the sky shows what is coming, and this much of it by the time it is here. */
const OMEN_SECONDS = 30;
const OMEN_SHARE = 0.5;
/** What comes next, and in how many seconds. */
export interface Omen { weather: number; seconds: number }

/** How the land looks. `blinding` is for matches in which a sandstorm hides armies. */
export function moodOf(season: number, weather: number, blinding: boolean, omen?: Omen): Mood {
  const of = (kind: number): Mood => ({ ...CALM, ...SEASONS[season], ...WEATHERS[kind], ...(blinding && kind === Kind.sandstorm && BLINDING) });
  const now = of(weather);
  const near = omen && weather === Kind.clear ? Math.max(0, 1 - omen.seconds / OMEN_SECONDS) * OMEN_SHARE : 0;
  if (!near) return now;
  // Light, haze and wind turn first. Drops, grains and blindness come with the weather itself.
  const then = of(omen!.weather);
  const toward = (key: "hazeAmount" | "clouds" | "lush" | "wind") => now[key] + (then[key] - now[key]) * near;
  const tint = (key: "grade" | "haze") => `#${new Color(now[key]).lerp(new Color(then[key]), near).getHexString()}`;
  return { ...now, grade: tint("grade"), haze: tint("haze"), hazeAmount: toward("hazeAmount"), clouds: toward("clouds"), lush: toward("lush"), wind: toward("wind") };
}

/** Turns season and weather into light, haze, wind, rain and flying sand, and eases between them. */
export class Weather {
  private readonly streaks: Mesh<InstancedBufferGeometry>;
  private readonly center = uniform(new Vector3());
  private readonly spread = uniform(60);
  private readonly strength = uniform(0);
  private readonly sandy = uniform(0);
  /** Metres per pixel, so that a drop is never thinner than the screen can show. */
  private readonly thin = uniform(0.02);
  private goal: Mood = CALM;
  private kind: number = Kind.clear;
  private started = false;
  private puffs = 0;

  constructor(private readonly stage: Stage, private readonly particles: Particles) {
    const plane = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(plane.index);
    geometry.setAttribute("position", plane.getAttribute("position"));
    geometry.instanceCount = STREAKS;
    this.streaks = new Mesh(geometry, this.material());
    this.streaks.frustumCulled = false;
    this.streaks.matrixAutoUpdate = false;
    this.streaks.renderOrder = 8;
    this.streaks.visible = false;
    stage.scene.add(this.streaks);
  }

  set(season: number, weather: number, blinding: boolean, omen?: Omen): void {
    this.goal = moodOf(season, weather, blinding, omen);
    this.kind = weather;
    if (weather === Kind.rain || weather === Kind.sandstorm) this.sandy.value = weather === Kind.sandstorm ? 1 : 0;
  }

  update(seconds: number): void {
    const { air, rig, settings } = this.stage;
    const ease = this.started ? 1 - Math.exp(-seconds * 0.8) : 1;
    this.started = true;
    const color = new Color();
    air.grade.value.lerp(color.set(this.goal.grade), ease);
    air.haze.value.lerp(color.set(this.goal.haze), ease);
    const toward = (slot: { value: number }, goal: number) => { slot.value += (goal - slot.value) * ease; };
    toward(air.hazeAmount, this.goal.hazeAmount);
    toward(air.clouds, this.goal.clouds);
    toward(air.lushness, this.goal.lush);
    toward(air.wetness, this.goal.wet);
    toward(air.dust, this.goal.dust);
    toward(air.wind, this.goal.wind * (settings.reducedMotion ? 0.35 : 1));
    toward(this.strength, this.goal.streaks * (settings.reducedMotion ? 0.3 : 1));
    this.streaks.visible = this.strength.value > 0.02;
    this.streaks.geometry.instanceCount = Math.round(STREAKS * settings.particles);
    this.center.value.set(rig.center.x, rig.center.y, rig.center.z);
    this.thin.value = Math.max(0.02, rig.metresPerPixel);
    this.spread.value = Math.min(rig.reach, 90);
    if (this.kind === Kind.sandstorm && !settings.reducedMotion) {
      this.puffs += seconds * 26 * settings.particles;
      for (; this.puffs > 1; this.puffs--) {
        const [x, z] = [rig.center.x + (Math.random() * 2.2 - 1.3) * rig.reach, rig.center.z + (Math.random() * 2.2 - 1.3) * rig.reach];
        gust(this.particles, x, this.stage.ground.topAt(x, z), z);
      }
    }
  }

  dispose(): void {
    this.stage.scene.remove(this.streaks);
    this.streaks.geometry.dispose();
    (this.streaks.material as MeshBasicNodeMaterial).dispose();
  }

  /** Drops and grains live in a box that wraps around the camera, so none is ever spawned on the CPU. */
  private material(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const time = this.stage.air.time;
    const roll = (salt: number): Node<"float"> => hash(instanceIndex.add(salt * 7919)) as unknown as Node<"float">;
    const velocity = mix(vec3(3.5, -26, 1.6), vec3(26, -1.2, 11), this.sandy);
    const box = vec3(this.spread.mul(2), 26, this.spread.mul(2));
    const start = vec3(roll(1), roll(2), roll(3)).mul(box);
    const moved = start.add(velocity.mul(time).mul(roll(4).mul(0.4).add(0.8)));
    const wrapped = fract(moved.sub(this.center).div(box)).mul(box).add(this.center).sub(vec3(this.spread, 3, this.spread));
    const direction = normalize(velocity);
    const side = normalize(cross(direction, this.stage.air.toCamera));
    const long = mix(float(0.75), float(1.1), this.sandy).mul(this.spread.div(50).max(0.6));
    material.positionNode = wrapped.add(direction.mul(positionGeometry.x).mul(long)).add(side.mul(positionGeometry.y).mul(this.thin).mul(mix(0.55, 0.9, this.sandy))) as unknown as Node<"vec3">;
    material.colorNode = mix(vec3(0.72, 0.8, 0.86), vec3(0.95, 0.72, 0.42), this.sandy);
    material.opacityNode = this.strength.mul(varying(smoothstep(-1, 0.6, positionGeometry.x))).mul(mix(0.5, 0.42, this.sandy));
    return material;
  }
}
