import { PERSONALITIES, type PersonalityKey } from "../generated/data.ts";
import { Command, OBJECTIVES, Relation } from "../generated/interface.ts";
import type { Memories } from "../rivals/memory.ts";

/** Operations of the `edit` command, see docs/SIMULATION_DESIGN.md. */
export const Edit = { tile: 0, building: 1, units: 2, stock: 3, objective: 4, play: 5, erase: 6, relation: 7, army: 8, memory: 9 } as const;
export const edit = (operation: number, a = 0, b = 0, c = 0): number[] => [Command.edit, operation, a, b, c, 0];

/** A goal of the engine. `what` is a good or a building, where the kind needs one. */
export interface Goal { kind: (typeof OBJECTIVES)[number]; what: number; amount: number }
/** What a map from the editor asks of its player. */
export interface MapRules {
  description: string;
  /** Without goals the match is a skirmish: outlast every enemy. */
  goals: readonly Goal[];
  /** Rivals that start at peace with the player, by seat. */
  peace: readonly number[];
}
export const NO_RULES: MapRules = { description: "", goals: [], peace: [] };

/** The commands that turn a world in the editor into a match. The rulers on it know the player from `memories`. */
export const begin = ({ goals, peace }: Pick<MapRules, "goals" | "peace">, memories: Memories = {}): number[][] => [
  ...peace.map((seat) => edit(Edit.relation, 0, seat, Relation.peace)),
  ...goals.map(({ kind, what, amount }) => edit(Edit.objective, OBJECTIVES.indexOf(kind), what, amount)),
  ...(Object.keys(memories) as PersonalityKey[]).map((key) => edit(Edit.memory, PERSONALITIES.indexOf(key), memories[key])),
  edit(Edit.play),
];
