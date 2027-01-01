import { BALANCE, DIFFICULTIES, NOMADS, PERSONALITIES } from "../../generated/data.ts";
import { Controller, MapKind, MAX_PLAYERS } from "../../generated/interface.ts";

export interface Opponent { personality: number; difficulty: number; team: number }
export interface SkirmishSetup {
  map: number;
  /** Tiles along one side. */
  size: number;
  /** What the player typed. Any text is a valid seed. */
  seed: string;
  /** Percent of the normal start goods. */
  startGoods: number;
  fog: boolean;
  /** Every few days the weakest realm falls. */
  reckoning: boolean;
  team: number;
  opponents: readonly Opponent[];
}

export const MAPS = [MapKind.oasis, MapKind.riverValley, MapKind.desert, MapKind.mountainPass, MapKind.coast, MapKind.plains] as const;
export const SIZES = [96, 128, 192, 256, 320] as const;
export const START_GOODS = [50, 100, 200, 400] as const;
export const MAX_OPPONENTS = MAX_PLAYERS - 1;
/** The smallest map on which that many castles do not stand in each other's fields. */
export const roomFor = (players: number): number => (players <= 4 ? 96 : players <= 6 ? 128 : players <= 8 ? 192 : 256);
export const RECKONING = { day: BALANCE.reckoning_first_day, count: BALANCE.reckoning_every_days };

/** The bit of the mode word that turns the reckoning on. */
const MODE_RECKONING = 2;

export const randomSeed = (): string => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000);

/** 64 bits from any text. Plain numbers keep their value, so a shared number gives the same map everywhere. */
export function seedWords(seed: string): [low: number, high: number] {
  const text = seed.trim();
  let value: bigint;
  if (/^\d{1,19}$/.test(text)) value = BigInt(text);
  else {
    // FNV-1a
    value = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(text)) value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
  }
  return [Number(BigInt.asIntN(32, value)), Number(BigInt.asIntN(32, value >> 32n))];
}

/** The world config words described in docs/SIMULATION_DESIGN.md. Seat 0 is the player. */
export function configWords(setup: SkirmishSetup, mode = 0): number[] {
  const [low, high] = seedWords(setup.seed);
  const normal = DIFFICULTIES.indexOf("normal");
  return [
    setup.size, low, high, setup.map, setup.opponents.length + 1, setup.startGoods, setup.fog ? 0 : 1, mode | (setup.reckoning ? MODE_RECKONING : 0),
    Controller.human, setup.team, 0, normal,
    ...setup.opponents.flatMap((one) => [Controller.computer, one.team, one.personality, one.difficulty]),
  ];
}

export const isRaider = (personality: number): boolean => NOMADS.includes(PERSONALITIES[personality]!);
/** Survival is a match in which nobody but raiders stands on the other side. */
export const isSurvival = ({ opponents }: SkirmishSetup): boolean => opponents.length > 0 && opponents.every((one) => isRaider(one.personality));

export function defaultSetup(): SkirmishSetup {
  return { map: MapKind.riverValley, size: 128, seed: randomSeed(), startGoods: 100, fog: true, reckoning: false, team: 0, opponents: [{ personality: PERSONALITIES.indexOf("falcon"), difficulty: DIFFICULTIES.indexOf("normal"), team: 1 }] };
}
/** A calm first match: one beginner who builds rather than attacks. */
export function tutorialSetup(): SkirmishSetup {
  return { ...defaultSetup(), startGoods: 200, opponents: [{ personality: PERSONALITIES.indexOf("architect"), difficulty: DIFFICULTIES.indexOf("beginner"), team: 1 }] };
}
