import type { ComponentChildren, JSX } from "preact";
import { BANNERS, EXPERIENCE, RANKED } from "../../../generated/progression";
import type { MessageKey } from "../../../localization";
import type { Settled } from "../../../network/contract";
import type { RatingChange } from "../../../network/online/messages";
import { isPlaced, levelOf, rankOf } from "../../../network/progress";
import { Cloth, Icon } from "../../components";
import { useText } from "../../context";
import type { IconName } from "../../icons";
import { experienceText, LevelBar, missionName, RankBadge, rankName, titleName } from "./Honours";

function RatingNews({ rating: { before, after }, games }: { rating: RatingChange; games: number }): JSX.Element {
  const text = useText();
  const [old, rank] = [rankOf(before), rankOf(after)];
  const placed = isPlaced(games);
  const change = <span class="sod-number">{text.t("board.rating")} {text.number(after)} <b class={after < before ? "is-bad" : "is-good"}>{text.signed(after - before)}</b></span>;
  const news: MessageKey | undefined = games === RANKED.placement_matches ? "rank.first" : !placed || rank.order === old.order ? undefined : rank.order > old.order ? "rank.up" : "rank.down";
  return <div class="sod-news"><RankBadge rating={after} games={games} detail={placed ? change : undefined} />{!placed && <p>{change}</p>}{news && <p class={news === "rank.down" ? "is-bad" : "is-good"}><strong>{text.t(news, { rank: rankName(text, rank) })}</strong></p>}</div>;
}

/** What a match brought this player. */
export function Rewards({ settled: { result, reward } }: { settled: Settled }): JSX.Element {
  const text = useText();
  const { level } = levelOf(reward.after);
  const line = (key: string, icon: IconName, words: ComponentChildren): JSX.Element => <li key={key}><Icon name={icon} />{words}</li>;
  const achievement = (id: string): MessageKey => `achievement.${id}` as MessageKey;
  const news = [
    ...(level > levelOf(reward.before).level ? [line("level", "up", text.t("level.up", { level }))] : []),
    ...reward.missions.filter(({ done }) => done).map((mission) => line(mission.mission, "check", text.t("reward.mission", { mission: missionName(text, mission) }))),
    ...(reward.full_week ? [line("week", "check", text.t("reward.fullWeek"))] : []),
    ...reward.achievements.map((id) => line(id, "crown", text.t("reward.achievement", { name: text.t(achievement(id)) }))),
    ...reward.titles.map((title) => line(title, "trophy", text.t("reward.bearing", { name: titleName(text, title) ?? title }))),
    ...reward.banners.map((banner) => <li key={banner}><Cloth banner={banner} />{text.t("reward.banner", { name: text.t(`banner.${BANNERS[banner]!.key}`) })}</li>),
  ];
  return (
    <section class="sod-rewards" aria-label={text.t("reward.title")}>
      {result.rating && <RatingNews rating={result.rating} games={reward.ranked_games} />}
      <div class="sod-news"><LevelBar experience={reward.after} /><p>{reward.experience ? text.t("reward.match", { reward: experienceText(text, reward.experience) }) : text.t("reward.none", { minutes: EXPERIENCE.minimum_minutes })}</p></div>
      {news.length > 0 && <ul class="sod-news">{news}</ul>}
    </section>
  );
}
