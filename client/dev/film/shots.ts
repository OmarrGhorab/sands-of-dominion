import { ONE_STONE } from "./one-stone";
import { NIGHT_BEFORE } from "./night-before";
import { TEN_THRONES } from "./ten-thrones";
import type { Shot } from "./shot";

export type { Dresser, Shot } from "./shot";
export const SHOTS: Record<string, Shot> = { ...ONE_STONE, ...NIGHT_BEFORE, ...TEN_THRONES };
