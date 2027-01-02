import { MapKind } from "../../src/generated/interface";
import { battle as field } from "../battle";
import { between, LIGHTS, type Light } from "./air";
import { raid } from "./scenes";
import { drift, ease, type Shot } from "./shot";
import { thrones, type Throne } from "./thrones";

const { dawn, late, battle, ember, night } = LIGHTS;
type Map = keyof typeof MapKind;
type Offset = readonly [x: number, height: number, z: number];

/** The land from above. Its seed and map are the same in every shot that shows all of it. */
const LAND = { map: MapKind.forest as number, seed: 7 };
/** Seconds at which each castle lights its fire: one, then another, then all at once. */
export const SIGNALS = [0.5, 1, 1.5, 1.75, 2, 2.25, 2.375, 2.5, 2.625, 2.75];

function land(light: Shot["light"], path: Shot["path"], seconds: number, signals: readonly number[]): Shot {
  let all: Throne[] = [];
  return {
    seconds, light, path, shadows: 260, lamps: 10,
    scene: async () => { const { play, thrones: found } = await thrones(LAND); all = found; play.start(); return play; },
    dress: (set, t) => {
      for (const { owner, top } of all) {
        const age = t - signals[owner]!;
        if (age < 0) continue;
        const size = 9 * Math.min(1, age * 5) * (1 + 0.5 * Math.exp(-age * 4));
        set.flame(top.x, top.z, size, 15);
        set.light(top.x, top.z, 24, 900 * Math.min(1, age * 6) * (1 + Math.exp(-age * 5)));
      }
    },
  };
}

/** One of ten castles comes down: the camera stands `eye` metres from its middle and looks at its keep. */
function fall(map: Map, owner: number, light: Light, eye: Offset, { look = [0, 9, 0] as Offset, fov = 42, at = 0.3, seed = 7, move = [1.5, 0.4, -2] as Offset } = {}): Shot {
  let castle: Throne = { owner, x: 0, z: 0, top: { x: 0, z: 0 } };
  const plus = (from: { x: number; z: number }, [x, y, z]: Offset, t: number): [number, number, number] => [from.x + x + move[0] * t, y + move[1] * t, from.z + z + move[2] * t];
  return {
    seconds: 2.5, light, shadows: 70, shake: 1.2, lamps: 6,
    scene: async () => {
      const { play, thrones: all } = await thrones({ map: MapKind[map], seed });
      castle = all[owner]!;
      play.start();
      play.cue(at, () => play.fell(owner));
      return play;
    },
    path: (t) => ({ eye: plus(castle, eye, t), look: plus(castle.top, look, 0), fov }),
  };
}

/** The one that is left, and the dark where nine others stood. The upper half stays empty for the name. */
function last(owner: number, eye: Offset, seconds: number): Shot {
  let all: Throne[] = [];
  return {
    seconds, warm: 7, shadows: 120, lamps: 10, light: { ...night, turn: 20, density: 0.0012, height: 20, strength: 0.6, exposure: 1.25 },
    scene: async () => {
      const { play, thrones: found } = await thrones(LAND);
      all = found;
      play.start();
      for (const other of found) if (other.owner !== owner) play.fell(other.owner);
      return play;
    },
    dress: (set) => { const { top } = all[owner]!; set.flame(top.x, top.z, 7, 15); set.light(top.x, top.z, 22, 1100); for (const [x, z] of [[-20, 6], [-12, 26], [14, -18], [18, 24]] as const) set.light(top.x + x, top.z + z, 6, 420); },
    path: (t) => {
      const { top } = all[owner]!;
      const away = 1 - 0.02 * t;
      return { eye: [top.x + eye[0] * away, eye[1], top.z + eye[2] * away], look: [top.x - eye[0], 34, top.z - eye[2]], fov: 40 };
    },
  };
}

/** Trailer two: ten castles, and then one. Filmed from the air and from the ground; the match screen is in `screens.ts`. */
export const TEN_THRONES: Record<string, Shot> = {
  "ten-land": land((t) => between({ ...night, turn: 120, density: 0.0006, height: 30, strength: 1.5, exposure: 1.35 }, { ...dawn, turn: 120, density: 0.0006 }, ease((t - 2.4) / 2.6)), drift(4.5, [[256, 250, 530], [256, 0, 276], 42], [[256, 225, 500], [256, 0, 262], 42]), 4.5, SIGNALS),
  "ten-reckoning": land((t) => between({ ...late, turn: 60, density: 0.0006 }, { ...ember, turn: 60, density: 0.0008, strength: 1.2, fill: 0.4 }, ease(t / 2.6)), drift(3.5, [[330, 150, 480], [240, 0, 250], 46], [[300, 140, 470], [240, 0, 250], 46]), 3.5, SIGNALS.map(() => -1)),
  "ten-last": last(9, [-125, 24, 25], 4.5),
  "ten-fall-9": fall("desert", 3, battle, [26, 4, 50]),
  "ten-fall-8": fall("riverValley", 1, { ...battle, turn: 20 }, [44, 16, 36]),
  "ten-fall-7": fall("forest", 6, { ...battle, turn: 80 }, [14, 22, 58]),
  "ten-fall-6": fall("oasis", 4, { ...battle, turn: 30 }, [46, 4, 28]),
  "ten-fall-5": fall("coast", 8, { ...ember, turn: 300 }, [-20, 27, -56]),
  "ten-fall-4": fall("ruins", 2, { ...ember, turn: 200 }, [36, 4, 44]),
  "ten-fall-3": fall("mountainPass", 7, ember, [-10, 30, 56]),
  "ten-fall-2": fall("plains", 2, { ...ember, turn: 250 }, [10, 9, 56]),
  "ten-raid": { seconds: 3, light: { ...late, turn: 60 }, scene: raid, warm: 4, shadows: 50, shake: 0.8, path: drift(3, [[94, 1.6, 107], [102, 2, 92], 36], [[100, 1.6, 105.5], [105, 2, 92], 34]) },
  "ten-armies": { seconds: 3, light: { ...battle, turn: 50 }, scene: () => field(), warm: 4, shadows: 80, path: drift(3, [[97, 9, 150], [96, 1, 96], 52], [[96, 7, 142], [96, 1, 96], 52]) },
  "ten-charge-red": { seconds: 2, light: { ...battle, turn: 55 }, scene: () => field(), warm: 8, shadows: 50, shake: 1.5, path: drift(2, [[100, 1.3, 103], [80, 2, 97], 28], [[102, 1.3, 103], [84, 2, 97], 28]) },
  "ten-charge-blue": { seconds: 2, light: { ...battle, turn: 120 }, scene: () => field(), warm: 8, shadows: 50, shake: 1.5, path: drift(2, [[92, 1.3, 103], [112, 2, 97], 28], [[90, 1.3, 103], [108, 2, 97], 28]) },
  "ten-clash": { seconds: 2.5, light: { ...battle, turn: 70 }, scene: () => field(), warm: 10.5, shadows: 50, shake: 1.8, path: drift(2.5, [[96, 1.5, 116], [96, 2, 96], 48], [[96, 1.5, 113], [96, 2, 96], 48]) },
};
