import { BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry, LatheGeometry, Matrix4, PlaneGeometry, Vector2 } from "three/webgpu";
import { BUILDINGS, UNITS, type BuildingKey, type UnitKey } from "../generated/data";
import { ModelBuilder, type Model, type ModelInfo } from "./model";
import type { MaterialName } from "./palette";

/**
 * Simple, correctly sized shapes. Units use theirs as the far level of detail; everything else shows one only while its
 * real model loads or if it is missing.
 */
export function standIn(key: string): Model {
  const unit = UNITS.find((def) => def.key === key.replace(/_b$/, ""));
  if (unit) return unitShape(unit.key);
  const building = BUILDINGS.find((def) => def.key === key);
  if (building) return buildingShape(building.key);
  return propShape(key);
}

const move = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);

class Shape extends ModelBuilder {
  box(material: MaterialName, [w, h, d]: readonly number[], [x, y, z]: readonly number[], part = ""): this {
    return this.add(new BoxGeometry(w, h, d), material, part, move(x!, y! + h! / 2, z!));
  }
  tube(material: MaterialName, [top, bottom, h]: readonly number[], [x, y, z]: readonly number[], sides = 8, part = ""): this {
    return this.add(new CylinderGeometry(top, bottom, h, sides), material, part, move(x!, y! + h! / 2, z!));
  }
  lump(material: MaterialName, radius: number, [x, y, z]: readonly number[], squash = 1, detail = 0): this {
    return this.add(new IcosahedronGeometry(radius, detail) as BufferGeometry, material, "", move(x!, y!, z!).scale({ x: 1, y: squash, z: 1 } as never));
  }
}

function unitShape(key: UnitKey): Model {
  const def = UNITS.find((unit) => unit.key === key)!;
  if (def.class === "siege") return engineShape(key, def.radius ?? 0.8);
  const mounted = def.class === "cavalry" || key === "caravan";
  const lift = mounted ? 0.95 : 0;
  const parts: ModelInfo["parts"] = {
    leg_l: { pivot: [0.1, 0.85, 0] }, leg_r: { pivot: [-0.1, 0.85, 0] },
    arm_l: { pivot: [0.26, 1.38 + lift, 0] }, arm_r: { pivot: [-0.26, 1.38 + lift, 0] },
    ...(mounted && { leg_fl: { pivot: [0.18, 1, 0.6] }, leg_fr: { pivot: [-0.18, 1, 0.6] }, leg_bl: { pivot: [0.18, 1, -0.6] }, leg_br: { pivot: [-0.18, 1, -0.6] } }),
  };
  const shape = new Shape({ parts });
  const civil = def.class === "civilian" || def.class === "support";
  const armored = ["heavy_infantry", "swordsman", "shieldman", "halberdier", "royal_guard", "heavy_cavalry", "lancer", "commander", "mounted_commander"].includes(key);
  shape.box(civil ? "cloth" : "team", [0.42, 0.66, 0.26], [0, 0.8 + lift, 0]);
  shape.lump("skin", 0.14, [0, 1.62 + lift, 0]);
  shape.tube(armored ? "metal" : civil ? "cloth" : "team", [0.04, 0.17, 0.17], [0, 1.66 + lift, 0], 6);
  shape.box(civil ? "cloth" : "leather", [0.11, 0.56, 0.12], [0.26, 0.84 + lift, 0], "arm_l").box(civil ? "cloth" : "leather", [0.11, 0.56, 0.12], [-0.26, 0.84 + lift, 0], "arm_r");
  if (mounted) {
    shape.box("hide", [0.5, 0.62, 1.5], [0, 0.92, 0]).box("hide", [0.24, 0.8, 0.34], [0, 1.3, 0.82]).box("hide", [0.2, 0.24, 0.5], [0, 1.95, 1]);
    shape.box("team", [0.56, 0.3, 0.8], [0, 1.22, -0.1]);
    for (const [part, x, z] of [["leg_fl", 0.18, 0.6], ["leg_fr", -0.18, 0.6], ["leg_bl", 0.18, -0.6], ["leg_br", -0.18, -0.6]] as const) shape.box("hide", [0.13, 1, 0.14], [x, 0, z], part);
  } else shape.box("leather", [0.16, 0.85, 0.18], [0.1, 0, 0], "leg_l").box("leather", [0.16, 0.85, 0.18], [-0.1, 0, 0], "leg_r");
  const ranged = def.class === "ranged" || key === "mounted_archer";
  if (ranged) shape.box("wood_dark", [0.04, 1.2, 0.05], [0.26, 0.4 + lift, 0.06], "arm_l");
  else if (["spearman", "halberdier", "lancer", "royal_guard", "desert_rider", "standard_bearer"].includes(key)) shape.box("wood_dark", [0.045, 2.3, 0.045], [-0.26, 0.15 + lift, 0.1], "arm_r");
  else if (!civil) shape.box("metal", [0.05, 0.1, 0.75], [-0.26, 0.82 + lift, 0.4], "arm_r");
  if (["shieldman", "spearman", "swordsman", "heavy_infantry", "royal_guard"].includes(key)) shape.box("team", [0.07, 0.72, 0.5], [0.35, 0.8, 0.08], "arm_l");
  if (key === "standard_bearer") shape.box("team", [0.03, 0.8, 0.6], [-0.26, 1.7, -0.2], "arm_r");
  return shape.build();
}

function engineShape(key: UnitKey, radius: number): Model {
  const r = radius * 0.8;
  const wheels = [["wheel_fl", r, r], ["wheel_fr", -r, r], ["wheel_bl", r, -r], ["wheel_br", -r, -r]] as const;
  const parts: NonNullable<ModelInfo["parts"]> = { arm: { pivot: [0, 1.3, 0.2] }, ram: { pivot: [0, 1.4, 0] } };
  for (const [name, x, z] of wheels) parts[name] = { pivot: [x, 0.5, z] };
  const shape = new Shape({ parts });
  const turnWheel = new Matrix4().makeRotationZ(Math.PI / 2);
  for (const [name, x, z] of wheels) shape.add(new CylinderGeometry(0.5, 0.5, 0.14, 12), "wood_dark", name, move(x, 0.5, z).multiply(turnWheel));
  shape.box("wood", [r * 1.7, 0.25, r * 2.8], [0, 0.6, 0]);
  if (key === "catapult" || key === "trebuchet" || key === "ballista") shape.box("wood", [0.2, 1.3, 0.3], [r * 0.7, 0.7, 0.2]).box("wood", [0.2, 1.3, 0.3], [-r * 0.7, 0.7, 0.2]).box("wood_dark", [0.18, 0.18, r * 2.6], [0, 1.2, -r * 0.6], "arm");
  else if (key === "battering_ram") shape.box("thatch", [r * 1.9, 0.2, r * 3], [0, 2.1, 0]).box("wood_dark", [0.4, 0.4, r * 3.4], [0, 1.2, 0.3], "ram");
  else if (key === "siege_tower") shape.box("wood", [r * 1.9, 6.4, r * 1.9], [0, 0.8, 0]).box("team", [r * 2, 0.8, r * 2], [0, 5.2, 0]);
  else shape.box("wood", [r * 2.1, 2, 0.2], [0, 0.4, r]);
  return shape.build();
}

function buildingShape(key: BuildingKey): Model {
  const def = BUILDINGS.find((building) => building.key === key)!;
  const [w, d] = [def.size[0] * 2, def.size[1] * 2];
  const tall = (def.height ?? 0) * 2;
  const shape = new Shape({ anchors: { smoke: [[w * 0.3, 4.2, -d * 0.2]], fire: [[0, 2, 0], [w * 0.25, 2.5, d * 0.2]] } });
  switch (def.role) {
    case "wall": return shape.box(key === "palisade" || key === "barricade" ? "wood" : key === "reinforced_wall" ? "stone_dark" : "stone", [2, key === "barricade" ? 1.2 : key === "palisade" ? 3 : 4, 2], [0, 0, 0]).build();
    case "stairs": for (let i = 0; i < 6; i++) shape.box("stone", [2, ((i + 1) * 4) / 6, 1 / 3], [0, 0, 1 - (i + 0.5) / 3]); return shape.build();
    case "trench": case "canal": return shape.box(def.role === "canal" ? "water" : "dirt", [1.6, 0.08, 1.6], [0, 0, 0]).build();
    case "farm": return shape.box("dirt", [w, 0.1, d], [0, 0, 0]).build();
    case "gate": case "tower": case "keep":
      shape.box(key === "watchtower" || key === "arrow_platform" || key === "drawbridge" ? "wood" : "stone", [w * 0.94, Math.max(1, tall), d * 0.94], [0, 0, 0]);
      if (def.role === "gate") shape.box("wood_dark", [2.4, 3, 0.2], [0, 0, d * 0.47]);
      return shape.build();
    default: return shape.box("plaster", [w * 0.86, 3.2, d * 0.8], [0, 0, 0]).box("plaster", [w * 0.9, 0.4, 0.25], [0, 3.2, d * 0.39]).box("wood_dark", [1, 2, 0.1], [0, 0, d * 0.4]).build();
  }
}

function propShape(key: string): Model {
  const shape = new Shape({ anchors: key === "torch" ? { fire: [[0, 1.8, 0]] } : {}, parts: { flag: { pivot: [0, 2.6, 0] } } });
  if (key.endsWith("_edge")) return shape.box(key.startsWith("palisade") || key.startsWith("barricade") ? "wood" : "stone", [0.3, 0.9, 2], [0.85, key.startsWith("palisade") ? 2.6 : key.startsWith("barricade") ? 1 : 4, 0]).build();
  if (key.startsWith("palm")) {
    shape.tube("trunk", [0.13, 0.22, 5], [0, 0, 0], 7);
    for (let i = 0; i < 9; i++) shape.add(new ConeGeometry(0.34, 2.6, 4), "foliage", "", new Matrix4().makeRotationY(i * 0.7).multiply(move(0, 4.9, 0)).multiply(new Matrix4().makeRotationX(1.75)).multiply(move(0, 1.3, 0)));
    return shape.build();
  }
  if (key.startsWith("tree") || key === "fruit_tree") return shape.tube("trunk", [0.12, 0.2, 1.6], [0, 0, 0], 6).lump("foliage", 1.3, [0, 2.6, 0], 0.85, 1).build();
  if (key.startsWith("bush") || key === "reeds") return shape.lump("foliage", 0.5, [0, 0.3, 0], 0.7).build();
  if (/rock|deposit|rubble|cliff|boulder/.test(key)) return shape.lump(key === "iron_deposit" ? "stone_dark" : "rock", /cliff|deposit|large/.test(key) ? 0.95 : 0.4, [0, 0.25, 0], 0.7).build();
  if (/arrow|bolt|javelin/.test(key)) return shape.box("wood", [0.04, 0.04, key === "javelin" ? 1.5 : 0.8], [0, 0, 0]).box("metal", [0.06, 0.06, 0.12], [0, -0.01, key === "javelin" ? 0.78 : 0.42]).build();
  if (key === "banner") return shape.tube("wood_dark", [0.05, 0.05, 3], [0, 0, 0]).add(new PlaneGeometry(0.8, 1.6, 6, 6), "team", "flag", move(0.4, 2.1, 0)).build();
  if (key === "barrel") return shape.tube("wood", [0.3, 0.3, 0.8], [0, 0, 0]).build();
  if (key === "market_stall") return shape.box("wood", [1.8, 0.9, 1], [0, 0, 0]).box("cloth", [2, 0.1, 1.8], [0, 2.1, 0]).build();
  if (key === "scaffold") {
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) shape.box("wood", [0.09, 2, 0.09], [x * 0.95, 0, z * 0.95]);
    return shape.box("wood", [2, 0.06, 0.5], [0, 1.9, 0.75]).build();
  }
  if (key === "boat") return shape.box("wood", [1.4, 0.6, 4], [0, 0, 0]).box("cloth", [0.1, 2.6, 1.8], [0, 1.4, 0]).build();
  return shape.box("wood", [0.7, 0.7, 0.7], [0, 0, 0]).build();
}

/** Half the width of a full sack along its length, up to the cord around its neck and the frill behind it. */
const SACK = [[0, 0], [0.15, 0.02], [0.25, 0.1], [0.28, 0.24], [0.26, 0.4], [0.18, 0.53], [0.07, 0.59], [0.06, 0.62], [0.11, 0.69], [0, 0.66]] as const;

/** A sack that lies across a shoulder: flat, hanging down at both ends, and no two sides of it alike. */
function sack(): BufferGeometry {
  const made = new LatheGeometry(SACK.map(([wide, along]) => new Vector2(wide, along)), 16).rotateX(Math.PI / 2).translate(0, 0, -0.32);
  const at = made.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const lump = 1 + 0.07 * Math.sin(x * 17 + z * 9) + 0.06 * Math.sin(y * 21 - z * 13 + 1);
    at.setXYZ(i, x * lump, y * 0.74 * lump - 1.1 * z * z, z);
  }
  made.computeVertexNormals();
  return made;
}

/** What a villager has on the shoulder, per kind of load. */
export function loadShape(load: "logs" | "blocks" | "sack" | "jar" | "gear"): Model {
  const shape = new Shape();
  const lengthwise = (x: number, y: number) => move(x, y, 0).multiply(new Matrix4().makeRotationX(Math.PI / 2));
  if (load === "logs") for (const [x, y] of [[-0.1, 0], [0.1, 0], [0, 0.17]] as const) shape.add(new CylinderGeometry(0.1, 0.1, 1.5, 7), "trunk", "", lengthwise(x, y + 0.1));
  else if (load === "blocks") shape.box("stone", [0.5, 0.32, 0.4], [0, 0, 0]);
  else if (load === "sack") shape.add(sack(), "cloth", "", move(0, 0.24, 0));
  else if (load === "jar") shape.tube("plaster", [0.12, 0.22, 0.44], [0, 0, 0], 9).tube("stone_dark", [0.14, 0.1, 0.08], [0, 0.44, 0], 9);
  else shape.box("wood", [0.36, 0.3, 0.7], [0, 0, 0]).box("metal", [0.06, 0.06, 1], [0, 0.3, 0]);
  return shape.build();
}
