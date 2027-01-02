import { DIFFICULTIES } from "../generated/data";
import { isSurvival, type SkirmishSetup } from "../ui/screens/skirmish";

/** What a won match of one's own making counts for. Feats are kept beside the finished missions, and go along to the account with them. */
export function featsOf(setup: SkirmishSetup): string[] {
  if (isSurvival(setup)) return ["survival"];
  const rivals = setup.opponents.filter((one) => one.team !== setup.team);
  if (!rivals.length) return [];
  return rivals.some((one) => one.difficulty === DIFFICULTIES.indexOf("legendary")) ? ["skirmish", "legend"] : ["skirmish"];
}

/** In the order a player is likely to reach them. */
export const LOCAL_ACHIEVEMENTS = ["single_mission", "single_skirmish", "single_survival", "single_campaign", "single_legend"] as const;

/** The achievements of single player that this progress has earned. */
export function achievementsOf(progress: ReadonlyMap<string, unknown>, missions: readonly string[]): readonly string[] {
  const earned: Record<(typeof LOCAL_ACHIEVEMENTS)[number], boolean> = {
    single_mission: missions.some((id) => progress.has(id)),
    single_skirmish: progress.has("skirmish"),
    single_survival: progress.has("survival"),
    single_campaign: missions.length > 0 && missions.every((id) => progress.has(id)),
    single_legend: progress.has("legend"),
  };
  return LOCAL_ACHIEVEMENTS.filter((id) => earned[id]);
}
