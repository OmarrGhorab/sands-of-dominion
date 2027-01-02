import { BUILDINGS, type BuildingKey } from "../../src/generated/data";
import { MapKind, Terrain } from "../../src/generated/interface";
import { Fixture } from "../fixture";
import { Play } from "./play";

/** Where the walls of the fixture stand, in its tiles, and its keep. */
const WALLS = { left: 52, top: 46, right: 79, bottom: 75 };
const MARGIN = 2;

export interface Throne { owner: number; /** The middle of the castle, in metres. */ x: number; z: number; /** The middle of its keep. */ top: { x: number; z: number } }

/** A land with a castle for each of its rulers. The same plan for all, turned over in four ways around the keep that the map gave them. */
export async function thrones({ size = 256, map = MapKind.desert as number, seed = 7, players = 10, mode = 2, viewer = 255 } = {}): Promise<{ play: Play; thrones: Throne[] }> {
  const model = new Fixture("settlement");
  const play = await Play.open(size, { map, seed, players, mode, viewer });
  const plan = model.buildings.filter(({ kind, x, y }) => x >= WALLS.left && y >= WALLS.top && x + BUILDINGS[kind]!.size[0] - 1 <= WALLS.right && y + BUILDINGS[kind]!.size[1] - 1 <= WALLS.bottom);
  const keep = plan.find(({ kind }) => BUILDINGS[kind]!.key === "keep")!;
  const found = play.keeps().map((home): Throne => {
    const [flipX, flipY] = [home.owner & 1, home.owner & 2];
    const across = (x: number, wide: number): number => home.x + (flipX ? 6 - wide - (x - keep.x) : x - keep.x);
    const down = (y: number, deep: number): number => home.y + (flipY ? 6 - deep - (y - keep.y) : y - keep.y);
    const [x0, x1] = [across(WALLS.left, 1), across(WALLS.right, 1)].sort((a, b) => a - b) as [number, number];
    const [y0, y1] = [down(WALLS.top, 1), down(WALLS.bottom, 1)].sort((a, b) => a - b) as [number, number];
    for (let y = y0 - MARGIN; y <= y1 + MARGIN; y++) for (let x = x0 - MARGIN; x <= x1 + MARGIN; x++) {
      if (x < 0 || y < 0 || x >= size || y >= size || (x >= home.x && x < home.x + 6 && y >= home.y && y < home.y + 6)) continue;
      play.paint(x, y, Terrain.sand);
    }
    for (const { kind, x, y, rotation } of plan) {
      const { key, size: [w, h] } = BUILDINGS[kind]!;
      const [wide, deep] = rotation % 2 ? [h, w] : [w, h];
      const [left, top] = [across(x, wide), down(y, deep)];
      if (key === "keep" || left < 0 || top < 0 || left + wide > size || top + deep > size) continue;
      play.build(key as BuildingKey, home.owner, left, top, rotation);
    }
    return { owner: home.owner, x: x0 + x1 + 1, z: y0 + y1 + 1, top: { x: (home.x + 3) * 2, z: (home.y + 3) * 2 } };
  });
  return { play, thrones: found };
}
