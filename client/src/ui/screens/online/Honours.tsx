import type { ComponentChildren, JSX } from "preact";
import { LEVELS, MISSIONS, RANKED, TITLES, type Unlock } from "../../../generated/progression";
import type { Localization, MessageKey } from "../../../localization";
import type { MissionProgress, Mode } from "../../../network/online/messages";
import { isPlaced, levelOf, rankOf, type Rank } from "../../../network/progress";
import { Icon, Medal, ProgressBar } from "../../components";
import { useText } from "../../context";

/** The modes with a queue and a leaderboard. */
export const LADDERS = ["1v1", "ffa"] as const satisfies readonly Mode[];
export type Ladder = (typeof LADDERS)[number];
export const LADDER_NAMES = { "1v1": "mode.duel", ffa: "mode.free_for_all" } as const satisfies Record<Ladder, MessageKey>;

export const rankName = (text: Localization, { tier, division }: Rank): string => (division ? text.t("rank.division", { tier: text.t(`tier.${tier}`), division }) : text.t(`tier.${tier}`));
/** Nothing for players without a title. */
export function titleName(text: Localization, title: string): string | undefined {
  const known = TITLES.find(({ key }) => key === title);
  return known && text.t(`title.${known.key}`);
}
export function missionName(text: Localization, { mission }: MissionProgress): string {
  const known = MISSIONS.find(({ key }) => key === mission);
  return known ? text.t(`mission.${known.key}`, { count: known.goal }) : mission;
}
/** What is still to do for a banner or a title. */
export function unlockName(text: Localization, { level, weeks, tier }: Unlock): string | undefined {
  if (level !== undefined) return text.t("unlock.level", { level });
  if (weeks !== undefined) return text.t("unlock.weeks", { count: weeks });
  return tier && text.t("unlock.tier", { tier: text.t(`tier.${tier}`) });
}
export const experienceText = (text: Localization, amount: number): string => text.t("experience.amount", { amount: text.signed(amount) });

/** A medal with the name of the rank, or how many placement matches are left. */
export function RankBadge({ rating, games, detail }: { rating: number; games: number; detail?: ComponentChildren }): JSX.Element {
  const text = useText();
  const rank = isPlaced(games) ? rankOf(rating) : undefined;
  return (
    <div class="sod-rank">
      <Medal rank={rank} />
      <div><strong>{rank ? rankName(text, rank) : text.t("rank.none")}</strong><small class="sod-second">{detail ?? (rank ? `${text.t("board.rating")} ${text.number(rating)}` : text.t("rank.placement", { have: games, limit: RANKED.placement_matches }))}</small></div>
    </div>
  );
}

export function LevelBar({ experience }: { experience: number }): JSX.Element {
  const text = useText();
  const { level, into, needed } = levelOf(experience);
  const label = text.t("level", { level });
  const rest = level === LEVELS.top ? text.t("level.top") : text.t("level.next", { have: into, limit: needed });
  return <div class="sod-level"><strong>{label}</strong><ProgressBar label={label} tone="action" value={needed ? into : 1} max={needed || 1} text={rest} /><small class="sod-second">{rest}</small></div>;
}

export function MissionRow({ mission }: { mission: MissionProgress }): JSX.Element {
  const text = useText();
  const { goal, experience } = MISSIONS.find(({ key }) => key === mission.mission) ?? { goal: mission.progress, experience: 0 };
  const name = missionName(text, mission);
  const count = text.t("resource.of", { have: mission.progress, limit: goal });
  return (
    <li class={mission.done ? "is-done" : ""}>
      <span>{name}</span><b class="sod-number">{mission.done ? <><Icon name="check" /><span class="sod-hidden">{count}</span></> : count}</b>
      <ProgressBar thin label={name} tone={mission.done ? "healthy" : "action"} value={mission.progress} max={goal} text={count} /><small class="sod-second">{experienceText(text, experience)}</small>
    </li>
  );
}

