import { Color, MeshBasicNodeMaterial, type Node } from "three/webgpu";
import {
  abs, atan, attribute, cross, float, Fn, fract, length, max, min, mix, normalize, positionGeometry, select, sin, smoothstep, varying, vec2, vec3, vec4,
} from "three/tsl";
import { BUILDINGS, RULERS, UNITS } from "../generated/data";
import { Power, UnitFlag } from "../generated/interface";
import type { Placement } from "../game/contract";
import type { Buildings, Site } from "./buildings";
import { instance } from "./batch";
import type { Projectiles } from "./projectiles";
import { Quads } from "./quads";
import { METRES_PER_UNIT, TILE, yawOfRotation } from "./scale";
import { Batches, type Stage } from "./stage";
import type { Track } from "./tracks";
import { footprint } from "./walls";

type F = Node<"float">;
type V4 = Node<"vec4">;

/** Shapes, so that meaning never rests on color alone. */
const Mark = { ring: 0, dashed: 1, double: 2, corners: 3, move: 4, attack: 5, allowed: 6, blocked: 7, rally: 8, spot: 9 } as const;
const MORALE_BROKEN = 20 * 2.55;
const ORDER_SECONDS = 0.9;
const BAR_SECONDS = 4;
/** The circle of lights that shows how far a ruler reaches, and how long it takes to open. */
const LIGHTS = 84;
/** Half the width of the crown over a ruler, in pixels. */
const CROWN = 9;
const OPEN_SECONDS = 0.7;

interface Order { x: number; z: number; kind: "move" | "attack"; age: number }

/** Everything drawn for the player rather than for the world: selection, health, orders and placement. */
export class Markers {
  selected: ReadonlySet<number> = new Set();
  building: number | undefined;
  viewer = 0;
  /** Whether a player is on the viewer's side. */
  friendly: (owner: number) => boolean = (owner) => owner === this.viewer;
  private placement: Placement | undefined;
  /** Powers at work, by the unit of the ruler. */
  private readonly powers = new Map<number, { power: number; age: number }>();
  private rally: { x: number; z: number } | undefined;
  private readonly marks: Quads;
  private readonly bars: Quads;
  private readonly streaks: Quads;
  private readonly ghosts: Batches;
  private readonly orders: Order[] = [];

  constructor(private readonly stage: Stage) {
    this.marks = new Quads(stage.scene, this.markMaterial(), 3);
    this.bars = new Quads(stage.scene, this.barMaterial(), 10);
    this.streaks = new Quads(stage.scene, this.streakMaterial(), 5);
    this.ghosts = new Batches(stage, stage.ghostSurface, false, 4);
  }

  setPlacement(placement: Placement | undefined): void {
    this.placement = placement;
  }

  setRally(point: { x: number; y: number } | undefined): void {
    this.rally = point && { x: point.x * METRES_PER_UNIT, z: point.y * METRES_PER_UNIT };
  }

  order(x: number, y: number, kind: "move" | "attack"): void {
    this.orders.push({ x: x * METRES_PER_UNIT, z: y * METRES_PER_UNIT, kind, age: 0 });
  }

  /** A ruler uses a power: lights run out from them as far as it reaches, and stay while it works. */
  power(unit: number, power: number): void {
    this.powers.set(unit, { power, age: 0 });
  }

  update(seconds: number, units: readonly Track[], buildings: Buildings, projectiles: Projectiles): void {
    const { rig, ground, settings } = this.stage;
    const palette = settings.colorblind ? SAFE : PLAIN;
    for (const quads of [this.marks, this.bars, this.streaks]) quads.begin();
    const mark = (shape: number, x: number, y: number, z: number, w: number, h: number, yaw: number, color: Color, alpha: number, phase = 0) => this.marks.push(x, y + 0.08, z, yaw, w, h, shape, phase, color.r, color.g, color.b, alpha);
    const bar = (x: number, y: number, z: number, wide: number, share: number, color: Color, broken: boolean, kind: number) => this.bars.push(x, y, z, wide * rig.metresPerPixel, share, broken ? 1 : 0, kind, rig.metresPerPixel, color.r, color.g, color.b, 1);

    for (const [unit, one] of this.powers) if ((one.age += seconds) > RULERS.powers[one.power]!.lasts) this.powers.delete(unit);
    const reach = RULERS.reach * TILE;
    const stirring = units.flatMap((track) => {
      const power = this.powers.get(track.id);
      if (!power || track.gone >= 0) return [];
      const { lasts } = RULERS.powers[power.power]!;
      return [{ track, radius: reach * Math.min(1, power.age / OPEN_SECONDS), color: POWERS[power.power]!, alpha: Math.min(1, (lasts - power.age) * 2) }];
    });
    const lights = (track: Track, radius: number, color: Color, alpha: number): void => {
      const size = Math.max(0.42, rig.metresPerPixel * 4);
      const turn = this.stage.air.time.value * 0.15;
      for (let i = 0; i < LIGHTS; i++) {
        const way = turn + (i / LIGHTS) * Math.PI * 2;
        const [x, z] = [track.x + Math.cos(way) * radius, track.z + Math.sin(way) * radius];
        mark(Mark.spot, x, ground.topAt(x, z), z, size, size, 0, color, alpha);
      }
    };

    for (const { track, radius, color, alpha } of stirring) lights(track, radius, color, alpha);
    for (const track of units) {
      const chosen = this.selected.has(track.id);
      const mine = track.owner === this.viewer;
      const friend = mine || this.friendly(track.owner);
      const def = UNITS[track.kind]!;
      const radius = def.radius ? def.radius * 1.15 * TILE * 0.62 : def.class === "cavalry" ? 1.3 : 0.68;
      const color = mine ? palette.own : friend ? palette.ally : palette.enemy;
      const grow = Math.max(1, rig.metresPerPixel * 9 / radius);
      if (chosen && track.gone < 0) mark(mine ? Mark.ring : friend ? Mark.double : Mark.dashed, track.x, track.y, track.z, radius * grow, radius * grow, 0, color, 1);
      if (def.key === "ruler" && track.gone < 0) {
        // In a crowd of sixty everybody must see who wears the crown.
        bar(track.x, track.y + 3.6, track.z, CROWN, 1, mine ? palette.work : color, false, 2);
        if (!chosen) mark(Mark.double, track.x, track.y, track.z, radius * grow, radius * grow, 0, color, 0.75);
        if (chosen && friend && !this.powers.has(track.id)) lights(track, reach, color, 0.4);
      }
      if (def.key === "captive" && !chosen && track.gone < 0) mark(Mark.dashed, track.x, track.y, track.z, radius * grow, radius * grow, 0, color, 0.9);
      // Everybody whom a power carries along stands in its light.
      const by = def.class === "civilian" || track.gone >= 0 ? undefined : stirring.find((one) => one.track.owner === track.owner && Math.hypot(one.track.x - track.x, one.track.z - track.z) < one.radius);
      if (by) mark(Mark.ring, track.x, track.y, track.z, radius * grow, radius * grow, 0, by.color, by.alpha * 0.9);
      const broken = (track.flags & UnitFlag.broken) !== 0 || track.morale < MORALE_BROKEN;
      const hurt = track.hp < 255 && (track.hurt < BAR_SECONDS || chosen);
      if (track.gone < 0 && (chosen || hurt || broken)) {
        const share = track.hp / 255;
        const tall = def.class === "cavalry" ? 3.6 : def.class === "siege" ? 3.2 : 2.6;
        if (rig.currentZoom > 0.4 || chosen) bar(track.x, track.y + tall, track.z, def.class === "siege" ? 22 : 13, share, friend ? health(share, palette) : palette.enemy, broken, 0);
      }
    }
    for (const site of buildings.sites.values()) {
      const chosen = site.id === this.building;
      const hurt = site.hp < 255 && (site.hurt < BAR_SECONDS || site.fire > 0);
      const rising = site.progress < 255;
      if (!(chosen || hurt || rising) || !rig.sees(site.cx, site.cz, 12)) continue;
      if (chosen) this.outline(site, mark, site.owner === this.viewer ? palette.own : this.friendly(site.owner) ? palette.ally : palette.enemy);
      const share = rising ? site.progress / 255 : site.hp / 255;
      const color = rising ? palette.work : this.friendly(site.owner) ? health(share, palette) : palette.enemy;
      bar(site.cx, site.cy + buildings.heightOf(site) + 0.8, site.cz, Math.min(40, 20 + site.w * 5), share, color, false, rising ? 1 : 0);
    }

    for (const order of this.orders) {
      order.age += seconds;
      const attack = order.kind === "attack";
      mark(attack ? Mark.attack : Mark.move, order.x, ground.topAt(order.x, order.z), order.z, 1.3, 1.3, 0, attack ? palette.enemy : palette.own, 1, Math.min(1, order.age / ORDER_SECONDS));
    }
    while (this.orders[0] && this.orders[0].age >= ORDER_SECONDS) this.orders.shift();
    if (this.rally) mark(Mark.rally, this.rally.x, ground.topAt(this.rally.x, this.rally.z), this.rally.z, 1, 1, 0, palette.own, 1);
    this.place(mark, palette);

    for (const [from, to, burning] of projectiles.streaks()) this.streaks.push(...from, 0.035, ...to, 0, ...(burning ? [1, 0.45, 0.1, 0.8] : [1, 0.95, 0.85, 0.5]));
    for (const quads of [this.marks, this.bars, this.streaks]) quads.end();
  }

  dispose(): void {
    for (const quads of [this.marks, this.bars, this.streaks]) quads.dispose();
    this.ghosts.dispose();
  }

  private outline(site: Site, mark: (shape: number, x: number, y: number, z: number, w: number, h: number, yaw: number, color: Color, alpha: number) => void, color: Color): void {
    mark(Mark.corners, site.cx, site.cy, site.cz, (site.w * TILE) / 2 + 0.35, (site.h * TILE) / 2 + 0.35, 0, color, 1);
  }

  private place(mark: (shape: number, x: number, y: number, z: number, w: number, h: number, yaw: number, color: Color, alpha: number) => void, palette: typeof PLAIN): void {
    this.ghosts.begin();
    const { placement, rally } = this;
    if (rally) this.ghosts.get("banner").push(instance({ x: rally.x, y: this.stage.ground.topAt(rally.x, rally.z), z: rally.z, red: palette.own.r, green: palette.own.g, blue: palette.own.b, b: 1 }));
    if (placement) {
      const { ground } = this.stage;
      const [w, h] = footprint(placement.kind, placement.rotation);
      const key = BUILDINGS[placement.kind]!.key;
      for (const tile of placement.tiles) {
        const color = tile.allowed ? palette.allowed : palette.blocked;
        const [x, z] = [(tile.x + w / 2) * TILE, (tile.y + h / 2) * TILE];
        this.ghosts.get(key).push(instance({ x, y: ground.topAt(x, z), z, yaw: yawOfRotation(placement.rotation), red: color.r, green: color.g, blue: color.b, glow: tile.allowed ? 0 : 1, b: 1 }));
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
          const [tx, tz] = [(tile.x + i + 0.5) * TILE, (tile.y + j + 0.5) * TILE];
          mark(tile.allowed ? Mark.allowed : Mark.blocked, tx, ground.topAt(tx, tz), tz, 0.94, 0.94, 0, color, 0.9);
        }
      }
    }
    this.ghosts.end();
  }

  // Materials -------------------------------------------------------------------------------------------------------------

  private quad(): [V4, V4, V4, V4] {
    return [0, 1, 2, 3].map((i) => attribute<"vec4">(`quad${i}`, "vec4")) as unknown as [V4, V4, V4, V4];
  }

  /** Flat on the ground, pulled towards the camera so that small bumps never cut it. An orthographic view hides the shift. */
  private markMaterial(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const [place, size, tint] = this.quad();
    const corner = vec2(positionGeometry.x, positionGeometry.y.negate());
    material.positionNode = place.xyz.add(vec3(corner.x.mul(size.x), 0, corner.y.mul(size.y))).add(this.stage.air.toCamera.mul(1.1)) as unknown as Node<"vec3">;
    const at = varying(corner.mul(size.xy), "vAt") as unknown as Node<"vec2">;
    const half = varying(size, "vSize") as unknown as V4;
    const color = varying(tint, "vTint") as unknown as V4;
    const shape = half.z;
    const time = this.stage.air.time;
    material.colorNode = color.rgb;
    material.opacityNode = Fn(() => {
      const r = half.x;
      const d = length(at).div(r);
      const px = max(float(0.035), float(0.05).div(r));
      const band = (center: F, width: number, value: F): F => smoothstep(px.add(width), width, abs(value.sub(center))) as unknown as F;
      const turn = atan(at.y, at.x).div(Math.PI * 2);
      const ring = max(band(float(0.86), 0.055, d as unknown as F), smoothstep(0.9, 0.2, d).mul(0.16));
      const dashes = band(float(0.86), 0.06, d as unknown as F).mul(smoothstep(0.3, 0.36, abs(fract(turn.mul(8)).sub(0.5)).mul(1.0).add(0.12)));
      const twin = max(band(float(0.9), 0.035, d as unknown as F), band(float(0.68), 0.035, d as unknown as F));
      const inset = half.xy.sub(abs(at));
      const edge = smoothstep(0.3, 0.2, min(inset.x, inset.y));
      const long = max(inset.x, inset.y);
      const corners = edge.mul(smoothstep(1.35, 1.25, long)).add(float(0.06));
      const age = half.w;
      const shrink = mix(1, 0.45, age.mul(age.oneMinus().add(1)));
      const chevrons = band(shrink.mul(0.85) as unknown as F, 0.07, d as unknown as F).add(smoothstep(0.24, 0.16, d)).mul(age.oneMinus());
      const cross = min(abs(at.x.sub(at.y)), abs(at.x.add(at.y)));
      const strike = smoothstep(0.24, 0.16, cross).mul(smoothstep(0.8, 0.7, d)).add(band(shrink.mul(0.95) as unknown as F, 0.05, d as unknown as F)).mul(age.oneMinus());
      const frame = smoothstep(0.16, 0.1, min(inset.x, inset.y));
      const dot4 = smoothstep(0.22, 0.14, length(at));
      const allowed = frame.mul(0.85).add(dot4.mul(0.8)).add(0.16);
      const hatch = smoothstep(0.12, 0.05, abs(fract(at.x.add(at.y).mul(0.9)).sub(0.5)).sub(0.1));
      const blocked = max(frame, max(smoothstep(0.2, 0.12, cross), hatch.mul(0.4))).mul(0.9).add(0.12);
      const beat = fract(time.mul(0.6));
      const rally = band(beat as unknown as F, 0.05, d as unknown as F).mul(beat.oneMinus()).add(smoothstep(0.3, 0.22, d));
      const pick = (id: number, yes: unknown, no: unknown) => select(abs(shape.sub(id)).lessThan(0.5), yes as F, no as F) as unknown;
      const alpha = pick(Mark.ring, ring, pick(Mark.dashed, dashes, pick(Mark.double, twin, pick(Mark.corners, corners, pick(Mark.move, chevrons, pick(Mark.attack, strike, pick(Mark.allowed, allowed, pick(Mark.blocked, blocked, pick(Mark.rally, rally, smoothstep(1, 0.5, d)))))))))) as F;
      return min(alpha, 1).mul(color.a);
    })();
    return material;
  }

  /** Health and building progress. Sizes are in pixels, so bars stay readable at every zoom. */
  private barMaterial(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false });
    const [place, size, tint] = this.quad();
    const { right, up } = this.stage.air;
    const px = size.w;
    const wide = place.w;
    const tall = px.mul(11);
    material.positionNode = place.xyz.add(right.mul(positionGeometry.x).mul(wide.add(px.mul(2)))).add(up.mul(positionGeometry.y).mul(tall)) as unknown as Node<"vec3">;
    const at = varying(vec2(positionGeometry.x.mul(wide.div(px).add(2)), positionGeometry.y.mul(11)), "vAt") as unknown as Node<"vec2">;
    const info = varying(vec4(wide.div(px), size.x, size.y, size.z), "vInfo") as unknown as V4;
    const color = varying(tint, "vTint") as unknown as V4;
    const half = info.x;
    const row = at.y.add(7);
    const inBar = abs(row).lessThan(3.5).and(abs(at.x).lessThan(half.add(1.5)));
    const inside = abs(row).lessThan(2).and(abs(at.x).lessThan(half));
    const filled = at.x.lessThan(half.mul(info.y.mul(2).sub(1)));
    // Quarter notches give the value without color; building progress has slanted stripes instead.
    const notch = abs(fract(at.x.div(half).mul(2)).sub(0.5)).greaterThan(0.46);
    const stripe = fract(at.x.add(row).mul(0.14)).lessThan(0.5);
    const shade = select(info.w.greaterThan(0.5), select(stripe, float(1), float(0.6)), select(notch, float(0.55), float(1)));
    const fill = select(filled, color.rgb.mul(shade).mul(row.mul(0.12).add(1)), vec3(0.05, 0.035, 0.025));
    // A torn white flag over anyone whose morale broke.
    const pole = abs(at.x.add(4)).lessThan(0.9).and(at.y.greaterThan(-2)).and(at.y.lessThan(10.5));
    const wave = sin(at.x.mul(0.7).add(this.stage.air.time.mul(6)));
    const cloth = at.x.greaterThan(-4).and(at.x.lessThan(6)).and(at.y.greaterThan(wave.add(3))).and(at.y.lessThan(wave.add(9.5)));
    const flag = info.z.greaterThan(0.5).and(pole.or(cloth));
    // Three points on a band, over a ruler. It stands where the flag would.
    const points = abs(fract(at.x.div(CROWN - 1).add(0.5)).sub(0.5)).mul(-14).add(7.5);
    const crown = (grown: number) => abs(at.x).lessThan(grown + CROWN - 1).and(at.y.greaterThan(-3 - grown)).and(at.y.lessThan(points.add(grown * 1.6)));
    const crowned = info.w.greaterThan(1.5);
    const dark = vec3(0.015, 0.01, 0.008);
    material.colorNode = select(crowned, select(crown(0), color.rgb.mul(select(at.y.lessThan(-0.5), float(0.7), float(1))), dark), select(inBar, select(inside, fill, dark), select(cloth, vec3(0.95, 0.92, 0.85), vec3(0.02, 0.015, 0.01)))) as unknown as Node<"vec3">;
    material.opacityNode = select(crowned, select(crown(1.5), float(1), float(0)), select(inBar, float(0.92), select(flag, float(1), float(0))));
    return material;
  }

  private streakMaterial(): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const [from, to, tint] = this.quad();
    const along = positionGeometry.x.mul(0.5).add(0.5);
    const line = to.xyz.sub(from.xyz);
    const side = normalize(cross(line, this.stage.air.toCamera));
    material.positionNode = mix(from.xyz, to.xyz, along).add(side.mul(positionGeometry.y).mul(from.w).mul(along)) as unknown as Node<"vec3">;
    const color = varying(tint, "vTint") as unknown as V4;
    material.colorNode = color.rgb;
    material.opacityNode = color.a.mul(varying(along, "vAlong").pow(2));
    return material;
  }
}

const colors = <K extends string>(set: Record<K, string>): Record<K, Color> => Object.fromEntries(Object.entries<string>(set).map(([key, value]) => [key, new Color(value)])) as Record<K, Color>;
const PLAIN = colors({ own: "#F4E3B0", ally: "#7FC8D8", enemy: "#E2422F", good: "#7FBF4A", fair: "#E8B23A", poor: "#D9482F", work: "#E8C46A", allowed: "#8FD060", blocked: "#E04330" });
const SAFE: typeof PLAIN = colors({ own: "#FFFFFF", ally: "#7CC7F2", enemy: "#D55E00", good: "#4AA3E0", fair: "#F0E442", poor: "#D55E00", work: "#E6E6E6", allowed: "#8CD2FF", blocked: "#D55E00" });

const POWERS: Record<number, Color> = { [Power.rally]: new Color("#8CF07A"), [Power.charge]: new Color("#FF6A2B"), [Power.stand]: new Color("#6FC8FF") };

const health = (share: number, palette: typeof PLAIN): Color => (share > 0.6 ? palette.good : share > 0.3 ? palette.fair : palette.poor);
