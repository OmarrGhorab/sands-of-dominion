import type { World } from "../../src/renderer";
import type { HudHandle } from "../../src/ui";
import { BUILDINGS, type BuildingKey } from "../../src/generated/data";
import { Command, MapKind, Terrain } from "../../src/generated/interface";
import type { Settings } from "../../src/ui/settings";
import type { Play } from "./play";
import { ease } from "./shot";
import { thrones } from "./thrones";

/** The player's mouse and keys, seen and felt by the real interface. */
export interface Hand {
  /** Where a place in tiles is on the screen. */
  ground(x: number, y: number): { x: number; y: number };
  /** The middle of the button or tab whose name begins with `label`. */
  button(label: string): { x: number; y: number };
  move(to: { x: number; y: number }, seconds?: number): void;
  show(visible: boolean): void;
  press(button?: number): void;
  release(button?: number): void;
  key(code: string): void;
}
interface Stage { hand: Hand; hud: HudHandle; play: Play; world: World }

export interface ScreenShot {
  seconds: number;
  warm?: number;
  /** How fast the world runs, at a second of the shot. */
  speed?(seconds: number): number;
  scene(): Promise<Play>;
  /** The game's camera: a place in metres, zoom, quarter turns and degrees above the horizon. */
  camera(seconds: number): { x: number; z: number; zoom: number; turn?: number; tilt?: number };
  cues?: readonly (readonly [at: number, act: (stage: Stage) => void])[];
  /** What the players call themselves, by seat. */
  names?: readonly string[];
  settings?: Partial<Settings>;
}

const NAMES = ["Amira", "Tariq", "Yusuf", "Layla", "Hamza", "Nadia", "Idris", "Salma", "Karim", "Zayn"];
const kindOf = (key: BuildingKey): number => BUILDINGS.findIndex((def) => def.key === key);

/** The corner of the land where the player's castle stands: its middle in tiles, set when the scene is laid out. */
const home = { x: 190, y: 197 };
/** The free village next to it, set in the same way. */
const village = { x: 128, y: 128 };

/** The player's own castle among the ten, with an open field south of it. */
async function match(prepare: (play: Play) => void = () => undefined): Promise<Play> {
  const { play, thrones: all } = await thrones({ map: MapKind.desert, viewer: 0 });
  home.x = all[0]!.x / 2;
  home.y = all[0]!.z / 2;
  for (let y = home.y + 17; y < Math.min(play.size - 2, home.y + 52); y++) for (let x = home.x - 34; x < home.x + 34; x++) play.paint(Math.floor(x), Math.floor(y), Terrain.sand);
  for (const good of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) play.stock(good, 180 + ((good * 137) % 220) + (good ? 0 : 900));
  play.muster(0, "villager", 30, home.x, home.y + 19);
  prepare(play);
  play.start();
  return play;
}

/** The match as the player sees it, for the parts of trailer two that show what one does in the game. */
export const SCREENS: Record<string, ScreenShot> = {
  "ten-wall": {
    seconds: 2.4, warm: 1, names: NAMES, speed: (t) => (t < 1 ? 1 : 14),
    scene: () => match(),
    camera: (t) => ({ x: home.x * 2 + 2 + t, z: home.y * 2 + 44, zoom: 1.5 + t * 0.03 }),
    cues: [
      [-0.9, ({ hud }) => { (hud.input as unknown as { o: { placement: { begin(kind: number): void } } }).o.placement.begin(kindOf("sandstone_wall")); }],
      [-0.5, ({ hand }) => hand.move(hand.ground(home.x - 11, home.y + 22), 0.3)],
      [0, ({ hand }) => hand.press()],
      [0.05, ({ hand }) => hand.move(hand.ground(home.x + 13, home.y + 22), 0.75)],
      [0.85, ({ hand }) => hand.release()],
      [0.87, ({ hud, hand }) => { hud.input.run("menu"); hand.show(false); }],
    ],
  },
  "ten-town": {
    seconds: 2.4, warm: 0.4, names: NAMES, speed: () => 7,
    scene: () => match(),
    camera: (t) => ({ x: home.x * 2 + 2, z: home.y * 2 + 46, zoom: 1.95 + t * 0.07, turn: 0.1 }),
    cues: [[-0.3, ({ play }) => {
      const plan: [BuildingKey, number, number][] = [["house", -10, 20], ["house", -7, 20], ["house", -4, 21], ["bakery", 0, 20], ["market", 4, 20], ["house", 9, 20], ["granary", -9, 24], ["well", -5, 25], ["house", -2, 25], ["windmill", 1, 25], ["house", 5, 26], ["warehouse", 8, 25], ["house", -13, 22], ["house", 12, 22], ["house", 12, 26], ["tavern", -13, 26]];
      for (const [key, x, y] of plan) play.say(0, [Command.build, kindOf(key), Math.round(home.x + x), Math.round(home.y + y), 0]);
    }]],
  },
  "ten-bag": {
    seconds: 2.4, warm: 1, names: NAMES,
    scene: () => match((play) => { play.muster(0, "swordsman", 42, home.x, home.y + 24); play.muster(0, "archer", 36, home.x, home.y + 27); play.muster(0, "lancer", 18, home.x + 8, home.y + 24); }),
    camera: () => ({ x: home.x * 2, z: home.y * 2 + 10, zoom: 1.1 }),
    cues: [
      [0.1, ({ hand }) => hand.key("Tab")],
      [0.3, ({ hand }) => hand.move(hand.button("Town"), 0.35)],
      [0.7, ({ hand }) => { hand.press(); hand.release(); }],
      [0.9, ({ hand }) => hand.move(hand.button("House"), 0.4)],
      [1.5, ({ hand }) => hand.move(hand.button("Hospital"), 0.5)],
    ],
  },
  "ten-formation": {
    seconds: 6, warm: 7, names: NAMES, speed: (t) => (t > 0 ? 5 : 3),
    scene: () => match((play) => {
      play.muster(0, "shieldman", 36, home.x - 4, home.y + 27);
      play.muster(0, "spearman", 36, home.x, home.y + 30);
      play.muster(0, "swordsman", 36, home.x + 5, home.y + 27);
      play.muster(0, "royal_guard", 12, home.x, home.y + 25);
    }),
    camera: (t) => ({ x: home.x * 2 + 3.2 * ease((t - 0.5) / 1.2), z: home.y * 2 + 64 - 10.2 * ease((t - 0.5) / 1.2), zoom: 1.95 + ease(t / 6) * 0.12 }),
    cues: [
      [-6.8, ({ hud }) => { hud.model.select(hud.model.ownArmy().map(({ id }) => id)); hud.input.orderTo({ x: home.x * 1024, y: (home.y + 30) * 1024 }, false); }],
      [0.1, ({ hand }) => hand.move(hand.button("Wedge"), 0.3)],
      [0.5, ({ hand }) => { hand.press(); hand.release(); }],
      [1.6, ({ hand }) => hand.move(hand.button("Shield wall"), 0.3)],
      [2, ({ hand }) => { hand.press(); hand.release(); }],
      [3.1, ({ hand }) => hand.move(hand.button("Square"), 0.3)],
      [3.5, ({ hand }) => { hand.press(); hand.release(); }],
      [4.6, ({ hand }) => hand.move(hand.button("Line"), 0.3)],
      [5, ({ hand }) => { hand.press(); hand.release(); }],
    ],
  },
  "ten-village": {
    seconds: 3, warm: 7, names: NAMES, speed: (t) => (t > 0 ? 2 : 4),
    scene: () => match((play) => {
      const [square] = play.places("public_square", 10).concat(play.places("public_square")).sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
      village.x = square!.x + 1.5;
      village.y = square!.y + 1.5;
      play.muster(0, "light_cavalry", 16, village.x - 2, village.y + 4);
      play.muster(0, "swordsman", 24, village.x + 3, village.y + 4);
    }),
    camera: (t) => ({ x: village.x * 2, z: village.y * 2, zoom: 2.3 + t * 0.06 }),
  },
  "ten-results": {
    seconds: 3, warm: 52, names: NAMES, speed: () => 4,
    // The rivals have fought each other before the player's guard ends it, so that the table has a story to tell.
    scene: async () => {
      const armies: number[][] = [];
      const play = await match((set) => {
        armies.push([...set.muster(0, "royal_guard", 60, home.x, home.y + 21), ...set.muster(0, "longbowman", 50, home.x, home.y + 19)]);
        for (let rival = 1; rival < 10; rival++) armies.push(set.muster(rival, rival % 2 ? "swordsman" : "spearman", 14 + ((rival * 7) % 17), home.x - 24 + (rival % 5) * 11, home.y + 30 + (rival > 4 ? 12 : 0)));
      });
      for (let rival = 1; rival < 10; rival++) play.send(rival, armies[rival]!, home.x, home.y + 38, { attack: true });
      play.cue(70, () => play.send(0, armies[0]!, home.x, home.y + 38, { attack: true }));
      return play;
    },
    camera: () => ({ x: home.x * 2, z: home.y * 2 + 46, zoom: 1.2 }),
    cues: [7, 3, 9, 1, 5, 8, 2, 6, 4].map((seat, i) => [-10.4 + i * 0.9, ({ play }) => play.fell(seat)] as const),
  },
};
