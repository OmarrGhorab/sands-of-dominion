import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { BY_FORCE } from "../../../game/ends";
import { EXPERIENCE, RANKED } from "../../../generated/progression";
import type { Account, OnlineApi, Queue } from "../../../network/contract";
import type { Week } from "../../../network/online/messages";
import { Button, Icon, ProgressBar } from "../../components";
import { useText } from "../../context";
import { defaultSetup } from "../skirmish";
import { useAttempt } from "./errors";
import { experienceText, LADDER_NAMES, LADDERS, MissionRow, RankBadge, type Ladder } from "./Honours";
import { Problem, useLoaded } from "./shared";

const HOUR = 3_600_000;
const INFO = { "1v1": "play.duel", ffa: "play.free_for_all" } as const;

function QueueBar({ queue, onStop }: { queue: Queue; onStop: () => void }): JSX.Element {
  const text = useText();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const crowd = queue.mode === "ffa";
  const have = text.t("queue.players", { have: queue.players, limit: queue.needed });
  return (
    <div class="sod-seeking">
      <Icon name="hourglass" />
      <div role="status"><strong>{text.t(LADDER_NAMES[queue.mode as Ladder])}, {text.t(queue.ranked ? "play.ranked" : "play.casual")}</strong><span>{crowd ? `${have}. ${text.t("queue.fewer")}` : text.t("online.searching")}</span></div>
      <b class="sod-number" role="timer">{text.duration(Math.max(0, (now - queue.since) / 1000))}</b>
      <Button onClick={onStop}>{text.t("online.stopSearch")}</Button>
      {crowd && <ProgressBar label={have} tone="action" value={queue.players} max={queue.needed} />}
    </div>
  );
}

function Missions({ week: { missions, renews } }: { week: Week }): JSX.Element {
  const text = useText();
  const hours = Math.max(1, Math.round((renews - Date.now()) / HOUR));
  const time = hours >= 48 ? text.t("days", { count: Math.round(hours / 24) }) : text.t("hours", { count: hours });
  return (
    <section class="sod-week">
      <header><h3>{text.t("week.title")}</h3><small class="sod-second">{text.t("week.renews", { time })}</small></header>
      <ul>{missions.map((mission) => <MissionRow key={mission.mission} mission={mission} />)}</ul>
      <p class="sod-second">{missions.every(({ done }) => done) ? text.t("week.done") : text.t("week.full", { reward: experienceText(text, EXPERIENCE.full_week) })}</p>
    </section>
  );
}

/** Opens a castle for two against one lord of the computer. Everything can still be changed in the room. */
function ShareCard({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const open = (): void => void attempt(async () => {
    const { map, size, startGoods, mechanics, opponents: [lord] } = defaultSetup();
    const { personality, difficulty } = lord!;
    await online.createRoom({ name: text.t("room.defaultName", { name: account.name }), mode: "cooperative", map, size, seats: 2, isPrivate: true, startGoods, mechanics, ...BY_FORCE, spectators: true });
    await online.setComputer(1, { personality, difficulty });
    await online.shareCastle(true);
  });
  return (
    <section class="sod-play-share">
      <Icon name="building.keep" />
      <div><h3>{text.t("castle.title")}</h3><p class="sod-second">{text.t("castle.info")}</p><Problem problem={problem} /></div>
      <Button variant="primary" icon="friends" disabled={busy || !!online.queue.value} onClick={open}>{text.t("castle.found")}</Button>
    </section>
  );
}

/** Finding a match, with what there is to gain from it. */
export function Play({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const { value: page } = useLoaded(() => online.player(account.id));
  const { value: week, problem: weekProblem } = useLoaded(() => online.week());
  const { busy, problem, attempt } = useAttempt();
  const queue = online.queue.value;
  return (
    <>
      <div class="sod-play">
        {LADDERS.map((mode) => {
          const rating = page?.ratings.find((one) => one.mode === mode);
          const games = rating?.games ?? 0;
          const find = (ranked: boolean) => (): void => void attempt(() => online.findMatch(mode, ranked));
          return (
            <section key={mode} class="sod-play-card">
              <h3>{text.t(LADDER_NAMES[mode])}</h3><p class="sod-second">{text.t(INFO[mode])}</p>
              {account.guest ? <p class="sod-play-guest"><Icon name="trophy" />{text.t("play.guest")}</p> : <RankBadge rating={rating?.rating ?? 0} games={games} detail={rating?.rank && games >= RANKED.placement_matches ? text.t("rank.position", { place: rating.rank }) : undefined} />}
              <div><Button variant="primary" icon="trophy" disabled={busy || !!queue || account.guest} hint={account.guest ? text.t("play.guest") : undefined} onClick={find(true)}>{text.t("play.ranked")}</Button><Button disabled={busy || !!queue} onClick={find(false)}>{text.t("play.casual")}</Button></div>
            </section>
          );
        })}
        {week ? <Missions week={week} /> : <section class="sod-week"><Problem problem={weekProblem} /></section>}
        <ShareCard online={online} account={account} />
      </div>
      {queue && <QueueBar queue={queue} onStop={() => void attempt(() => online.stopSearching())} />}
      <Problem problem={problem} />
    </>
  );
}
