import { CylinderGeometry, DoubleSide, MeshStandardNodeMaterial, Quaternion, Vector3, type BufferAttribute, type MeshBasicNodeMaterial, type Node } from "three/webgpu";
import {
  attribute, cos, Fn, fract, interleavedGradientNoise, int, ivec2, mix, normalize, screenCoordinate, sin, smoothstep, texture, textureLoad,
  uv, varyingProperty, vec3, vec4,
} from "three/tsl";
import { UNITS } from "../generated/data";
import { Actor, Beat, type Mover } from "./acting";
import { toViewNormal, type Atmosphere } from "./atmosphere";
import { Batch, type Instance, type Shape } from "./batch";
import { PLACE_SCALE, type Figure, type FigureLibrary, type Wick } from "./figure";
import { FIRELIGHT, FLAME_SHAPE } from "./flames";
import type { Stage } from "./stage";

type F = Node<"float">;
type V3 = Node<"vec3">;
type V4 = Node<"vec4">;

/** People are drawn a little larger than life, as in every game of this kind, so that they can be told apart. */
export const FIGURE_SIZE = 1.25;
/** Pixels of height above which a level of detail is used. */
const FINE = 105;
const MIDDLE = 40;
/** More people than this on screen are drawn one level coarser. */
const CROWD = 900;

/** Everybody's torch is strapped to the back, because both hands are busy. From the belt, in rest pose, to above the left shoulder. */
const CHEST = 3;
const FOOT = new Vector3(0.1, 1.12, -0.21);
const TORCH: Wick = { bone: CHEST, at: [0.34, 2.12, -0.3] };
const TORCH_FLAME = 1.25;

const instanceVectors = () => [0, 1, 2, 3, 4].map((i) => attribute<"vec4">(`instance${i}`, "vec4")) as unknown as [place: V4, state: V4, tone: V4, attitude: V4, shape: V4];

/** One row of a bone's matrix at the moment of this figure. */
function poseRow(figure: Figure, state: V4, column: Node<"int">): V4 {
  const read = (moment: F) => textureLoad(figure.poses, ivec2(column, int(moment.add(0.5)))) as unknown as V4;
  return mix(read(state.x as F), read(state.y as F), state.z) as unknown as V4;
}

/** Turns three rows around X, then Y, then Z, as for every other model. */
function facing(place: V4, attitude: V4): (x: V3 | V4, y: V3 | V4, z: V3 | V4) => [V3, V3, V3] {
  const turn = (angle: F) => ({ c: cos(angle).toVar(), s: sin(angle).toVar() });
  const [pitch, yaw, roll] = [turn(attitude.y as F), turn(place.w as F), turn(attitude.z as F)];
  return (x, y, z) => {
    const y1 = y.mul(pitch.c).sub(z.mul(pitch.s));
    const z1 = y.mul(pitch.s).add(z.mul(pitch.c));
    const x2 = x.mul(yaw.c).add(z1.mul(yaw.s));
    const z2 = z1.mul(yaw.c).sub(x.mul(yaw.s));
    return [x2.mul(roll.c).sub(y1.mul(roll.s)), x2.mul(roll.s).add(y1.mul(roll.c)), z2] as unknown as [V3, V3, V3];
  };
}

/** Where the wick burns on the map, and how large: nothing while the hand is empty. */
function burning(figure: Figure, wick: Wick): { at: V3; size: F } {
  const [place, state, , attitude, shape] = instanceVectors();
  const found = Fn(() => {
    const rows = [0, 1, 2].map((k) => poseRow(figure, state, int(wick.bone * 3 + k)).toVar());
    const [x, y, z] = rows.map((row, k) => vec3(row!.dot(vec4(...wick.at, 1)).mul((shape as unknown as Record<string, F>)["xyz"[k]!]!))) as unknown as [V3, V3, V3];
    const [a, b, c] = facing(place, attitude)(x, y, z);
    return vec4(vec3(a.x, b.x, c.x).add(place.xyz), rows[0]!.xyz.length().mul(shape.x).mul(attitude.w.clamp(0, 1)));
  })() as unknown as V4;
  return { at: found.xyz as unknown as V3, size: found.w as unknown as F };
}

/** Bends a figure to its moment, stands it on the map, and paints it from its pictures. */
function createFigureSurface(air: Atmosphere, figure: Figure): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ shadowSide: DoubleSide });
  const [place, state, tone, attitude, shape] = instanceVectors();
  // Rows of the turn from rest pose to world, for the normals in the picture.
  const turned = [0, 1, 2].map((i) => varyingProperty("vec3", `vTurn${i}`)) as unknown as [V3, V3, V3];
  const vTone = varyingProperty("vec4", "vTone") as unknown as V4;
  const vMore = varyingProperty("vec4", "vMore") as unknown as V4;

  const fire = figure.wick && burning(figure, figure.wick);
  const vFire = varyingProperty("vec4", "vFire") as unknown as V4;

  material.positionNode = Fn(() => {
    const bones = attribute("bones", "uvec4") as unknown as Node<"uvec4">;
    const weights = attribute<"vec4">("weights", "vec4");
    const rows = [vec4(0).toVar(), vec4(0).toVar(), vec4(0).toVar()] as const;
    for (const part of ["x", "y", "z", "w"] as const) {
      const column = int((bones as unknown as Record<string, Node<"uint">>)[part]!).mul(3).toVar();
      rows.forEach((row, k) => row.addAssign(poseRow(figure, state, column.add(k) as Node<"int">).mul((weights as unknown as Record<string, F>)[part]!)));
    }
    const p = vec4(attribute<"vec4">("position", "vec4").xyz.mul(PLACE_SCALE), 1);
    const local = vec3(rows[0].dot(p), rows[1].dot(p), rows[2].dot(p)).mul(shape.xyz);
    const columns = facing(place, attitude);
    const out = columns(rows[0].xyz as unknown as V3, rows[1].xyz as unknown as V3, rows[2].xyz as unknown as V3);
    turned.forEach((row, i) => row.assign(out[i]!));
    vTone.assign(tone);
    vMore.assign(vec4(attitude.x, attitude.w, shape.w, 0));
    const [x, y, z] = columns(vec3(local.x), vec3(local.y), vec3(local.z));
    const world = vec3(x.x, y.x, z.x).add(place.xyz).toVar();
    if (fire) vFire.assign(vec4(fire.at.sub(world), fire.size));
    return world;
  })();

  const at = uv();
  const paint = texture(figure.color, at).rgb as unknown as V3;
  const surface = texture(figure.surface, at) as unknown as V4;
  const rest = texture(figure.normal, at).rgb.mul(2).sub(1) as unknown as V3;
  const normal = normalize(vec3(turned[0].dot(rest), turned[1].dot(rest), turned[2].dot(rest))) as unknown as V3;
  material.normalNode = toViewNormal(normal);
  // The studio dyes team cloth crimson. Its red says how light the cloth is there, whatever the player's color.
  const dyed = vTone.rgb.mul(paint.r.mul(3.6));
  const seed = vMore.x;
  const sunned = vec3(1).add(vec3(0.12, 0.02, -0.1).mul(fract(seed.mul(7.3)).sub(0.5)));
  material.colorNode = vec4(mix(paint, dyed, surface.b).mul(sunned).mul(vMore.z), 1);
  material.roughnessNode = surface.r;
  // Where a seam lets armor into the edge of dyed cloth, the dye decides, or the edge would glitter.
  const metal = surface.g.mul(smoothstep(0, 0.3, surface.b).oneMinus()).toVar();
  material.metalnessNode = metal;
  let glow = vec3(0.5, 0.05, 0.02).mul(vTone.w).add(paint.mul(surface.a.oneMinus()).mul(3));
  glow = glow.add(paint.mul(air.mirror(normal, surface.r as unknown as F)).mul(metal));
  if (fire) {
    // Firelight on whoever holds it, never steady.
    const flicker = sin(air.time.mul(13).add(seed.mul(40))).mul(0.16).add(sin(air.time.mul(31).add(seed.mul(90))).mul(0.1)).add(1);
    const near = vFire.xyz.dot(vFire.xyz).add(0.05);
    const facesIt = normal.dot(normalize(vFire.xyz)).add(0.25).max(0);
    glow = glow.add(paint.add(0.02).mul(vec3(...FIRELIGHT)).mul(facesIt.div(near).mul(0.32)).mul(flicker).mul(vFire.w.clamp(0, 1)));
  }
  material.emissiveNode = glow as unknown as V3;
  material.maskNode = interleavedGradientNoise(screenCoordinate.xy).lessThan(vMore.y.mul(1.001)) as unknown as Node<"bool">;
  material.outputNode = air.finish();
  return material;
}

/** A pole with pitched tow around its head. */
function torchShape(): Shape {
  const way = new Vector3(...TORCH.at).sub(FOOT);
  const made = new CylinderGeometry(0.026, 0.02, 1, 5, 6, false);
  const place = made.getAttribute("position") as BufferAttribute;
  // The topmost ring but one is where the tow begins.
  for (let i = 0; i < place.count; i++) if (place.getY(i) > 0.3) place.setXYZ(i, place.getX(i) * 2.6, place.getY(i), place.getZ(i) * 2.6);
  made.scale(1, way.length(), 1).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize())).translate(...FOOT.clone().addScaledVector(way, 0.5).toArray());
  return { attributes: { position: place, normal: made.getAttribute("normal") as BufferAttribute }, index: made.index! };
}

/** Moves the torch with its bearer's back. */
function createTorchSurface(air: Atmosphere, figure: Figure): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ roughness: 0.9 });
  const [place, state, , attitude, shape] = instanceVectors();
  const turned = varyingProperty("vec3", "vTurned") as unknown as V3;
  const high = varyingProperty("float", "vHigh") as unknown as F;
  const fade = varyingProperty("float", "vFade") as unknown as F;
  material.positionNode = Fn(() => {
    const rows = [0, 1, 2].map((k) => poseRow(figure, state, int(CHEST * 3 + k)).toVar()) as unknown as [V4, V4, V4];
    const columns = facing(place, attitude);
    const own = attribute<"vec3">("position", "vec3");
    const way = attribute<"vec3">("normal", "vec3");
    const p = rows.map((row) => vec3(row.dot(vec4(own, 1)).mul(shape.x))) as unknown as [V3, V3, V3];
    const n = rows.map((row) => vec3(row.xyz.dot(way))) as unknown as [V3, V3, V3];
    const [x, y, z] = columns(...p);
    const [a, b, c] = columns(...n);
    turned.assign(vec3(a.x, b.x, c.x));
    high.assign(own.y);
    fade.assign(attitude.w);
    return vec3(x.x, y.x, z.x).add(place.xyz);
  })();
  material.normalNode = toViewNormal(normalize(turned) as unknown as V3);
  const tow = smoothstep(TORCH.at[1] - 0.3, TORCH.at[1] - 0.24, high);
  material.colorNode = vec4(mix(vec3(0.17, 0.085, 0.04), vec3(0.06, 0.04, 0.03), tow), 1);
  material.emissiveNode = vec3(...FIRELIGHT).mul(tow).mul(0.8) as unknown as V3;
  material.maskNode = interleavedGradientNoise(screenCoordinate.xy).lessThan(fade.mul(1.001)) as unknown as Node<"bool">;
  material.outputNode = air.finish();
  return material;
}

/** Everybody who looks alike, in three levels of detail. */
class Kind {
  readonly levels: Batch[];
  readonly flames?: Batch;
  private torch?: { stick: Batch; flame: Batch; surface: MeshStandardNodeMaterial; fire: MeshBasicNodeMaterial };
  private readonly surface: MeshStandardNodeMaterial;
  private readonly fire?: MeshBasicNodeMaterial;

  constructor(private readonly stage: Stage, readonly figure: Figure) {
    this.surface = createFigureSurface(stage.air, figure);
    this.levels = figure.levels.map((level) => new Batch(stage.scene, level, this.surface));
    if (!figure.wick) return;
    this.fire = this.flame(figure.wick, 1);
    this.flames = new Batch(stage.scene, FLAME_SHAPE(), this.fire, { castShadow: false, order: 6 });
  }

  get batches(): readonly Batch[] {
    return [...this.levels, ...(this.flames ? [this.flames] : []), ...(this.torch ? [this.torch.stick, this.torch.flame] : [])];
  }

  /** Draws somebody's torch. Nothing of it is made before the first night. */
  light(made: Instance): void {
    const { scene, air } = this.stage;
    if (!this.torch) {
      const [surface, fire] = [createTorchSurface(air, this.figure), this.flame(TORCH, TORCH_FLAME)];
      this.torch = { surface, fire, stick: new Batch(scene, torchShape(), surface), flame: new Batch(scene, FLAME_SHAPE(), fire, { castShadow: false, order: 6 }) };
    }
    this.torch.stick.push(made);
    this.torch.flame.push(made);
  }

  dispose(): void {
    for (const batch of this.batches) batch.dispose();
    for (const material of [this.surface, this.fire, this.torch?.surface, this.torch?.fire]) material?.dispose();
  }

  private flame(wick: Wick, scale: number): MeshBasicNodeMaterial {
    const [place, state, , attitude] = instanceVectors();
    const { at, size } = burning(this.figure, wick);
    // Walking leaves the flame behind.
    const wind = vec3(sin(place.w), 0, cos(place.w)).mul(state.w.mul(-0.3));
    return this.stage.flames.material(at, wind as unknown as V3, size.mul(scale) as unknown as F, attitude.x as F);
  }
}

/** Draws people, riders and animals, each at its own moment of its own clip. */
export class Figures {
  private readonly kinds = new Map<string, Kind>();
  private readonly actors = new WeakMap<Mover, Actor>();
  /** Soldiers on foot keep step with their own kind; villagers and horses walk as they like. */
  private readonly beats = new Map(UNITS.filter((def) => def.class === "infantry" || def.class === "ranged").map((def) => [def.key as string, new Beat()]));
  private level = 1;

  constructor(private readonly stage: Stage, private readonly library: FigureLibrary) {}

  /** `crowd` is how many were on screen in the last frame. */
  begin(crowd: number): void {
    const height = 1.8 * FIGURE_SIZE / this.stage.rig.metresPerPixel;
    this.level = Math.min(2, (height > FINE ? 0 : height > MIDDLE ? 1 : 2) + (crowd > CROWD ? 1 : 0));
    for (const beat of this.beats.values()) beat.begin();
    for (const kind of this.kinds.values()) for (const batch of kind.batches) batch.begin();
  }

  /** Draws one with `made` for everything but its moment, and a torch if it has one. False while there is no figure for the key. */
  push(key: string, mover: Mover, seconds: number, made: Instance, size = FIGURE_SIZE, torch = false): boolean {
    const look = this.library.look(key, (made.seed * 7.3) % 1);
    let kind = this.kinds.get(look);
    if (!kind) {
      const figure = this.library.get(look);
      if (!figure) return false;
      this.kinds.set(look, (kind = new Kind(this.stage, figure)));
    }
    let actor = this.actors.get(mover);
    if (!actor) this.actors.set(mover, (actor = new Actor()));
    const moment = actor.play(kind.figure.clips, mover, seconds, size, made.seed, this.beats.get(key));
    made.a = moment.from; made.b = moment.to; made.c = moment.share; made.d = mover.speed;
    made.sx = made.sy = made.sz = size * (0.97 + made.seed * 0.06);
    kind.levels[Math.min(this.level, kind.levels.length - 1)]!.push(made);
    kind.flames?.push(made);
    if (torch) kind.light(made);
    return true;
  }

  end(): void {
    for (const kind of this.kinds.values()) for (const batch of kind.batches) batch.end();
  }

  dispose(): void {
    for (const kind of this.kinds.values()) kind.dispose();
    this.kinds.clear();
  }
}
