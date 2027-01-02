import { BUILDINGS, type BuildingKey } from "../generated/data";

/** One straight or corner piece of a wall: which of the four sides is open. Side 0 is +X, then clockwise: +Z, -X, -Z. */
export const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

const EDGED = new Set<BuildingKey>(["palisade", "sandstone_wall", "reinforced_wall", "barricade", "aqueduct", "trench", "irrigation_canal", "pitch_ditch", "postern"]);
export const hasEdges = (kind: number): boolean => EDGED.has(BUILDINGS[kind]!.key);

const JOINING = new Set(["wall", "stairs", "gate", "tower", "keep", "postern"]);

/** Whether a parapet would stand between two buildings that should connect. */
export function joins(kind: number, neighbour: number | undefined): boolean {
  if (neighbour === undefined) return false;
  const { role } = BUILDINGS[kind]!;
  const other = BUILDINGS[neighbour]!.role;
  if (role === "trench" || role === "pitch") return other === role;
  if (role === "canal") return other === "canal" || other === "water";
  return JOINING.has(other);
}

/** Bit `side` is set where a wall at a tile needs its edge piece. */
export function openSides(kind: number, x: number, y: number, kindAt: (x: number, y: number) => number | undefined): number {
  let open = 0;
  SIDES.forEach(([dx, dy], side) => { if (!joins(kind, kindAt(x + dx, y + dy))) open |= 1 << side; });
  return open;
}

/** Yaw that turns an edge piece, modelled on +X, to a side. */
export const yawOfSide = (side: number): number => (-side * Math.PI) / 2;

/** Tiles covered by a building; odd rotations swap the sides. */
export function footprint(kind: number, rotation: number): [width: number, height: number] {
  const [w, h] = BUILDINGS[kind]!.size;
  return rotation & 1 ? [h, w] : [w, h];
}
