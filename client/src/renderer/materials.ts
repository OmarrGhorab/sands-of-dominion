import { DoubleSide, MeshStandardNodeMaterial, type Node } from "three/webgpu";
import {
  attribute, abs, clamp, cos, dot, float, floor, Fn, fract, If, int, interleavedGradientNoise, max, min, mix, normalize, positionGeometry,
  positionWorld, pow, round, screenCoordinate, select, sin, smoothstep, step, uniformArray, varying, varyingProperty, vec2, vec3, vec4,
} from "three/tsl";
import { Anim } from "../generated/interface";
import { Layer } from "./detail";
import { toViewNormal, type Atmosphere } from "./atmosphere";
import { Motion } from "./motion";
import { materialId, materialTables, type MaterialName } from "./palette";

type F = Node<"float">;
type V3 = Node<"vec3">;
type V4 = Node<"vec4">;

const f = (value: unknown): F => value as F;
const is = (value: F, wanted: number): Node<"bool"> => abs(value.sub(wanted)).lessThan(0.5) as unknown as Node<"bool">;

/** Instance words, as `Instance` in `batch.ts` lays them out. */
const words = () => [0, 1, 2, 3, 4].map((i) => attribute<"vec4">(`instance${i}`, "vec4")) as unknown as [V4, V4, V4, V4, V4];

function turn(v: V3, angles: V3): V3 {
  const c = cos(angles);
  const s = sin(angles);
  const x = vec3(v.x, v.y.mul(c.x).sub(v.z.mul(s.x)), v.y.mul(s.x).add(v.z.mul(c.x)));
  const y = vec3(x.x.mul(c.y).add(x.z.mul(s.y)), x.y, x.z.mul(c.y).sub(x.x.mul(s.y)));
  return vec3(y.x.mul(c.z).sub(y.y.mul(s.z)), y.x.mul(s.z).add(y.y.mul(c.z)), y.z) as unknown as V3;
}

/** Rotation in `xyz` and a lift or push in `w` for one part code of a unit. */
function unitMotion(code: F, state: V4, seed: F): V4 {
  const [anim, gait, walked, seconds] = [state.x, state.y, state.z, state.w];
  const out = vec4(0).toVar();
  const stride = walked.mul(4.4).add(seed.mul(6.28));
  const swing = f(sin(stride).mul(gait));
  const beat = fract(seconds.mul(0.9).add(seed));
  // Raise slowly, strike fast.
  const blow = f(smoothstep(0, 0.5, beat).sub(smoothstep(0.52, 0.64, beat)));
  const idle = f(sin(seconds.mul(1.3).add(seed.mul(40))));
  const striking = is(anim, Anim.attack);
  const shooting = is(anim, Anim.shoot);
  const working = is(anim, Anim.work).or(is(anim, Anim.repair));
  const carrying = is(anim, Anim.carry);
  const gallop = walked.mul(2.6).add(seed.mul(6.28));
  const hoof = (shift: number) => f(sin(gallop.add(shift)).mul(gait).mul(0.65));
  const draw = f(smoothstep(0, 0.55, beat).sub(smoothstep(0.6, 0.66, beat)));

  If(is(code, Motion.legLeft), () => { out.x.assign(swing.mul(0.62)); })
    .ElseIf(is(code, Motion.legRight), () => { out.x.assign(swing.mul(-0.62)); })
    .ElseIf(is(code, Motion.armRight), () => {
      out.x.assign(swing.mul(0.42).add(idle.mul(0.03)));
      If(striking, () => { out.x.assign(blow.mul(-2.3).sub(0.35)); })
        .ElseIf(shooting, () => { out.x.assign(-1.5); out.y.assign(draw.mul(-0.55)); })
        .ElseIf(working, () => { out.x.assign(blow.mul(-1.5).sub(0.5)); })
        .ElseIf(carrying, () => { out.x.assign(-1.25); });
    })
    .ElseIf(is(code, Motion.armLeft), () => {
      out.x.assign(swing.mul(-0.42).sub(idle.mul(0.03)));
      If(shooting, () => { out.x.assign(-1.5); })
        .ElseIf(striking, () => { out.x.assign(-0.5); })
        .ElseIf(working, () => { out.x.assign(blow.mul(-1.3).sub(0.5)); })
        .ElseIf(carrying, () => { out.x.assign(-1.25); });
    })
    .ElseIf(is(code, Motion.riderArm), () => {
      If(striking, () => { out.x.assign(blow.mul(-1.9)); }).ElseIf(shooting, () => { out.x.assign(-1.45); });
    })
    .ElseIf(is(code, Motion.head), () => { out.y.assign(sin(seconds.mul(0.5).add(seed.mul(30))).mul(0.35).mul(gait.oneMinus())); })
    .ElseIf(is(code, Motion.torso), () => { out.x.assign(gait.mul(0.06).add(select(working, blow.mul(-0.22).add(0.2), float(0)))); })
    .ElseIf(is(code, Motion.hoofFrontLeft), () => { out.x.assign(hoof(0)); })
    .ElseIf(is(code, Motion.hoofFrontRight), () => { out.x.assign(hoof(0.7)); })
    .ElseIf(is(code, Motion.hoofBackLeft), () => { out.x.assign(hoof(3.1)); })
    .ElseIf(is(code, Motion.hoofBackRight), () => { out.x.assign(hoof(3.8)); })
    .ElseIf(is(code, Motion.neck), () => { out.x.assign(sin(gallop.mul(2)).mul(gait).mul(0.07).add(idle.mul(0.05).mul(gait.oneMinus()))); })
    .ElseIf(is(code, Motion.tail), () => { out.z.assign(idle.mul(0.25)); out.x.assign(gait.mul(0.5)); })
    .ElseIf(is(code, Motion.wheel), () => { out.x.assign(walked.mul(1.6)); })
    .ElseIf(is(code, Motion.throwArm), () => {
      If(striking.or(shooting), () => { out.x.assign(smoothstep(0, 0.14, seconds).sub(smoothstep(0.7, 3, seconds)).mul(1.75)); });
    })
    .ElseIf(is(code, Motion.ram), () => { If(striking, () => { out.w.assign(blow.mul(-0.9)); }); });
  return out as unknown as V4;
}

/** The same for buildings and scenery: `state` is height limit, work, damage, spin. */
function stillMotion(code: F, state: V4): V4 {
  const out = vec4(0).toVar();
  If(is(code, Motion.sails), () => { out.z.assign(state.w); })
    .ElseIf(is(code, Motion.wheel), () => { out.x.assign(state.w); })
    .ElseIf(is(code, Motion.bridge), () => { out.x.assign(state.y.oneMinus().mul(-1.35)); })
    .ElseIf(is(code, Motion.ram), () => { out.w.assign(sin(state.w.mul(2)).mul(0.2)); });
  return out as unknown as V4;
}

export type SurfaceKind = "unit" | "still" | "ghost";

/**
 * The one material behind every model. The vertex stage poses the instance, the fragment stage paints the game material
 * baked into the vertex, so a whole building or soldier is a single draw.
 */
export function createSurface(air: Atmosphere, kind: SurfaceKind): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ metalness: 0, shadowSide: DoubleSide });
  const tables = materialTables();
  const colors = uniformArray(tables.colors, "vec4");
  const details = uniformArray(tables.details, "vec4");
  const [place, state, tone, attitude, shape] = words();
  const meta = attribute<"vec4">("part", "vec4");
  const world = varyingProperty("vec3", "vNormal");
  const local = varying(positionGeometry, "vLocal") as unknown as V3;
  const id = varying(meta.x, "vMaterial") as unknown as F;
  const vState = varying(state, "vState") as unknown as V4;
  const vTone = varying(tone, "vTone") as unknown as V4;
  const vMore = varying(vec4(attitude.x, attitude.w, shape.w, meta.w), "vMore") as unknown as V4;
  const base = varying(place.y, "vBase") as unknown as F;
  const packed = attribute<"float">("tint", "float") as unknown as F;
  const tint = varying(vec3(packed.mod(256), floor(packed.div(256)).mod(256), floor(packed.div(65536))).div(255), "vTint") as unknown as V3;
  const isMaterial = (value: F, name: MaterialName) => is(value, materialId(name));

  material.positionNode = Fn(() => {
    const p = vec3(attribute<"vec3">("position", "vec3")).toVar();
    const n = vec3(attribute<"vec3">("normal", "vec3")).toVar();
    const bend = (code: F, pivot: V3) => {
      const move = kind === "unit" ? unitMotion(code, state, attitude.x) : stillMotion(code, state);
      p.assign(turn(p.sub(pivot) as unknown as V3, move.xyz as unknown as V3).add(pivot).add(vec3(0, 0, move.w)));
      n.assign(turn(n as unknown as V3, move.xyz as unknown as V3));
    };
    if (kind !== "unit") {
      If(isMaterial(meta.x as unknown as F, "wheat"), () => { p.y.mulAssign(state.y.mul(0.9).add(0.1)); });
      If(is(meta.y as unknown as F, Motion.gate), () => { p.y.addAssign(state.y.mul(3.2)); });
    }
    bend(meta.y as unknown as F, attribute<"vec3">("pivot", "vec3"));
    bend(meta.z as unknown as F, attribute<"vec3">("parentPivot", "vec3"));
    if (kind === "unit") {
      const step = abs(sin(state.z.mul(4.4).add(attitude.x.mul(6.28))));
      p.y.addAssign(step.mul(state.y).mul(0.045));
    }
    const pivot = attribute<"vec3">("pivot", "vec3");
    If(is(meta.y as unknown as F, Motion.flag), () => {
      const reach = p.sub(pivot).length();
      p.z.addAssign(sin(air.time.mul(4.2).sub(reach.mul(2.6)).add(attitude.x.mul(9))).mul(reach).mul(0.13).mul(air.wind));
    });
    p.mulAssign(shape.xyz);
    const spin = vec3(attitude.y, place.w, attitude.z);
    p.assign(turn(p as unknown as V3, spin as unknown as V3));
    n.assign(normalize(turn(n as unknown as V3, spin as unknown as V3)));
    if (kind !== "unit") {
      const leafy = isMaterial(meta.x as unknown as F, "foliage").or(isMaterial(meta.x as unknown as F, "wheat"));
      If(leafy, () => {
        const phase = place.x.mul(0.21).add(place.z.mul(0.17)).add(attitude.x.mul(3));
        const high = pow(max(p.y, 0), 1.35).mul(0.016).add(0.01);
        const gust = sin(air.time.mul(1.35).add(phase)).mul(0.7).add(sin(air.time.mul(3.7).add(phase.mul(2.3)).add(p.x)).mul(0.3)).add(0.35);
        p.x.addAssign(gust.mul(high).mul(air.wind));
        p.z.addAssign(gust.mul(high).mul(0.45).mul(air.wind));
      });
    }
    world.assign(n);
    return p.add(place.xyz);
  })();

  const at = (kind === "unit" ? local : positionWorld) as unknown as V3;
  const look = colors.element(int(round(id))) as unknown as V4;
  const grain = details.element(int(round(id))) as unknown as V4;
  const facing = normalize(world) as unknown as V3;
  const side = abs(facing);
  const flat = side.y.greaterThan(0.62);
  const along = side.x.greaterThan(side.z);
  const uv = select(flat, at.xz, select(along, at.zy, at.xy)).mul(grain.y) as unknown as Node<"vec2">;
  const sampled = air.layer(uv, int(round(grain.x)) as unknown as Node<"int">).toVar() as unknown as V4;
  const relief = sampled.zw.sub(0.5).mul(2).mul(grain.z);
  const tilt = select(flat, vec3(relief.x, 0, relief.y), select(along, vec3(0, relief.y, relief.x), vec3(relief.x, relief.y, 0)));
  const normal = normalize(facing.add(tilt)) as unknown as V3;
  material.normalNode = toViewNormal(normal);

  const seed = vMore.x;
  const fade = vMore.y;
  // On the rim of a sliver, smoothed edges read past the baked values: unclamped, that is a white speck.
  const shade = f(clamp(vMore.w, 0, 1));
  const weather = grain.w;
  const warmth = vec3(1.07, 1, 0.9);
  const coolness = vec3(0.94, 1, 1.09);

  material.colorNode = Fn(() => {
    // The baked tint: 0.9 leaves a material as it is. On cloth, plaster and tiles a strong one is a dye, which hides the color beneath.
    const dye = tint.mul(tint).toVar();
    const most = max(dye.r, max(dye.g, dye.b));
    const takes = isMaterial(id, "cloth").or(isMaterial(id, "plaster")).or(isMaterial(id, "tile"));
    const dyed = select(takes, smoothstep(0.1, 0.5, most.sub(min(dye.r, min(dye.g, dye.b))).div(most.max(0.01))), float(0));
    // Not every house has the same awning: red becomes blue on some.
    If(isMaterial(id, "cloth").and(fract(seed.mul(3.7)).greaterThan(0.6)), () => { dye.assign(mix(dye.bgr, dye.ggg, 0.3)); });
    const own = select(isMaterial(id, "team"), vTone.rgb, look.rgb);
    const paint = mix(own, vec3(max(own.r, max(own.g, own.b))), dyed).mul(dye).div(0.9) as unknown as V3;
    const color = paint.mul(sampled.x.mul(2)).mul(mix(coolness, warmth, sampled.y)).toVar();
    if (kind !== "unit") {
      const height = positionWorld.y.sub(base);
      const macro = air.layer(positionWorld.xz.add(positionWorld.y.mul(0.6)).mul(0.045), Layer.cloud);
      const streaks = air.layer(vec2(uv.x.mul(1.7), uv.y.mul(0.11)) as unknown as Node<"vec2">, Layer.cloud).g;
      const cast = vec3(seed.sub(0.5).mul(0.12).add(1)).mul(mix(coolness, warmth, fract(seed.mul(7.3)).mul(0.7).add(0.15)));
      color.mulAssign(mix(vec3(1), cast.mul(macro.r.sub(0.5).mul(0.5).add(1)), weather));
      const damp = smoothstep(1.5, 0, height.add(macro.g.sub(0.5).mul(2))).mul(weather).mul(flat.select(0.2, 1));
      color.mulAssign(mix(vec3(1), vec3(0.72, 0.6, 0.47), damp.mul(0.85)));
      const run = smoothstep(0.52, 0.75, streaks).mul(weather).mul(flat.select(0, 1));
      color.mulAssign(mix(vec3(1), vec3(0.76, 0.68, 0.58), run.mul(0.6)));
      // Sun and blown sand pale everything that faces the sky.
      const dust = weather.mul(flat.select(1, 0)).mul(macro.g.mul(0.5).add(0.15));
      color.assign(mix(color, vec3(0.74, 0.55, 0.32).mul(sampled.x.add(0.45)), dust));
      If(isMaterial(id, "foliage"), () => {
        color.mulAssign(mix(vec3(0.72, 0.86, 0.8), vec3(1.22, 1.1, 0.78), fract(seed.mul(13.7)).mul(0.6).add(sampled.y.mul(0.4))));
      });
      const hurt = vState.z;
      const cracks = smoothstep(0.34, 0.24, air.layer(uv.mul(1.6) as unknown as Node<"vec2">, Layer.rock).x);
      const soot = smoothstep(0.35, 0.75, macro.g.add(hurt.mul(0.45)).sub(0.1));
      color.mulAssign(float(1).sub(cracks.mul(smoothstep(0.1, 0.6, hurt)).mul(0.75)));
      color.mulAssign(mix(vec3(1), vec3(0.34, 0.29, 0.26), soot.mul(hurt)));
    }
    color.mulAssign(vMore.z);
    color.mulAssign(mix(1, shade, 0.45));
    return vec4(color, 1);
  })();
  material.aoNode = shade;
  material.roughnessNode = look.w;

  const ember = f(sin(air.time.mul(11).add(positionWorld.x.mul(3))).mul(0.25).add(0.75));
  const fireLight = vec3(1, 0.32, 0.06).mul(vTone.w).mul(ember).mul(smoothstep(0.45, 0.75, air.layer(uv, Layer.cloud).g)).mul(0.6);
  const lamp = isMaterial(id, "glow").select(look.rgb.mul(ember).mul(1.6), vec3(0));
  // Light through leaves, so that trees are not black on the shaded side.
  const through = isMaterial(id, "foliage").or(isMaterial(id, "wheat")).select(look.rgb.mul(0.1), vec3(0));
  material.emissiveNode = (kind === "unit" ? lamp.add(vec3(0.5, 0.05, 0.02).mul(vTone.w)) : lamp.add(fireLight).add(through)) as unknown as V3;

  const solid = interleavedGradientNoise(screenCoordinate.xy).lessThan(fade.mul(1.001));
  if (kind === "unit") material.maskNode = solid as unknown as Node<"bool">;
  else {
    const built = positionWorld.y.lessThan(vState.x);
    material.maskNode = solid.and(built) as unknown as Node<"bool">;
    material.maskShadowNode = built.and(fade.greaterThan(0.5)) as unknown as Node<"bool">;
  }
  material.outputNode = air.finish();
  if (kind === "ghost") ghostly(material, air, vTone, normal);
  return material;
}

/** A placement preview: the model as tinted glass. Blocked ones are also striped, so the color is not the only cue. */
function ghostly(material: MeshStandardNodeMaterial, air: Atmosphere, tone: V4, normal: V3): void {
  const light = dot(normal, vec3(-0.3, 0.8, 0.5)).mul(0.35).add(0.75);
  const diagonal = fract(positionWorld.x.add(positionWorld.y).add(positionWorld.z).mul(0.8).sub(air.time.mul(0.25)));
  const stripe = mix(1, step(0.5, diagonal).mul(0.75).add(0.25), tone.w);
  material.transparent = true;
  material.depthWrite = true;
  material.emissiveNode = null;
  material.outputNode = vec4(tone.rgb.mul(light).mul(stripe.mul(0.4).add(0.6)), min(stripe, 1).mul(0.62)) as unknown as V4;
}
