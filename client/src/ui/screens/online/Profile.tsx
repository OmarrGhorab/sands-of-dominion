import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import { LOCAL_ACHIEVEMENTS } from "../../../campaign/feats";
import { PERSONALITIES } from "../../../generated/data";
import { BANNERS, PORTRAITS, TITLES } from "../../../generated/progression";
import type { MessageKey } from "../../../localization";
import type { Account, OnlineApi, Someone } from "../../../network/contract";
import type { PlayerPage } from "../../../network/online/messages";
import { isOpen, rankOf, type Merit } from "../../../network/progress";
import { Button, Cloth, Dialog, Icon, Portrait, Select } from "../../components";
import { useText } from "../../context";
import { Conduct } from "./Conduct";
import { useAttempt } from "./errors";
import { LADDER_NAMES, LADDERS, LevelBar, RankBadge, rankName, titleName, unlockName } from "./Honours";
import { Pending, Problem, useLoaded } from "./shared";

/** In the order a player is likely to reach them, first those of single player. */
const ACHIEVEMENTS = [...LOCAL_ACHIEVEMENTS, "online_first_victory", "online_ranked_debut", "online_full_week", "online_team_victory", "online_ten_victories", "online_giant_slayer", "online_last_realm", "online_hundred_victories"] as const;

export const rulerOf = (portrait: number): (typeof PORTRAITS)[number] => PORTRAITS[portrait] ?? "player";
const meritOf = ({ profile, full_weeks, peak }: PlayerPage): Merit => ({ experience: profile.experience, fullWeeks: full_weeks, peak: peak ?? undefined });

function Page({ page, children }: { page: PlayerPage; children?: ComponentChildren }): JSX.Element {
  const text = useText();
  const { profile, statistics, ratings, achievements, peak } = page;
  const title = titleName(text, profile.look.title);
  const numbers: readonly [MessageKey, string][] = [
    ["profile.matches", text.number(statistics.matches)], ["profile.victories", text.number(statistics.victories)], ["military.kills", text.number(statistics.kills)],
    ["profile.time", text.t("hours", { count: Math.round(statistics.seconds_played / 3600) })], ["profile.fullWeeks", text.number(page.full_weeks)],
  ];
  return (
    <div class="sod-profile">
      <section class="sod-profile-person">
        <div class="sod-standard"><Cloth banner={profile.look.banner} /><div class="sod-standard-portrait"><Portrait ruler={rulerOf(profile.avatar)} /></div></div>
        <h3><bdi>{profile.name}</bdi></h3>
        {title && <p class="sod-bearing">{title}</p>}
        <LevelBar experience={profile.experience} />
        {children}
      </section>
      <div>
        <section>
          <h3>{text.t("profile.ranks")}</h3>
          <div class="sod-ranks">
            {LADDERS.map((mode) => {
              const rating = ratings.find((one) => one.mode === mode);
              return <div key={mode}><h4>{text.t(LADDER_NAMES[mode])}</h4><RankBadge rating={rating?.rating ?? 0} games={rating?.games ?? 0} />{!!rating?.rank && <small class="sod-second">{text.t("rank.position", { place: rating.rank })}</small>}</div>;
            })}
          </div>
          {peak !== null && <p class="sod-second">{text.t("rank.peak", { rank: rankName(text, rankOf(peak)) })}</p>}
        </section>
        <section><h3>{text.t("profile.statistics")}</h3><dl class="sod-stat-row">{numbers.map(([label, value]) => <div key={label} class="sod-stat"><dd><b>{value}</b></dd><dt>{text.t(label)}</dt></div>)}</dl></section>
        <section>
          <h3>{text.t("profile.achievements")}</h3>
          <ul class="sod-achievements">
            {ACHIEVEMENTS.map((key) => {
              const earned = achievements.find(({ id }) => id === key);
              return <li key={key} class={earned ? "is-earned" : ""}><Icon name={earned ? "crown" : "hourglass"} /><div><strong>{text.t(`achievement.${key}`)}</strong><small>{text.t(`achievement.${key}.info`)}</small></div>{earned && <small class="sod-second">{text.day(earned.at)}</small>}</li>;
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Portrait, banner and title. Every choice counts at once. */
function Wardrobe({ online, account, merit, onClose }: { online: OnlineApi; account: Account; merit: Merit; onClose: () => void }): JSX.Element {
  const text = useText();
  const { problem, attempt } = useAttempt();
  const dress = (look: Parameters<OnlineApi["dress"]>[0]): void => void attempt(() => online.dress(look));
  const titles = [{ value: "", label: text.t("profile.noTitle") }, ...TITLES.filter((title) => isOpen(title, merit)).map(({ key }) => ({ value: key as string, label: text.t(`title.${key}`) }))];
  const closed = TITLES.filter((title) => !isOpen(title, merit));
  return (
    <Dialog size="large" icon="crown" title={text.t("profile.look")} onClose={onClose} footer={<><Problem problem={problem} /><Button variant="primary" onClick={onClose}>{text.t("close")}</Button></>}>
      <div class="sod-wardrobe">
        <section>
          <h3>{text.t("profile.portrait")}</h3>
          <div class="sod-portraits" role="radiogroup" aria-label={text.t("profile.portrait")}>
            {PORTRAITS.map((ruler, portrait) => <button key={ruler} type="button" role="radio" aria-checked={portrait === account.portrait} aria-label={ruler === "player" ? text.t("lord.player") : text.lord(PERSONALITIES.indexOf(ruler))} onClick={() => dress({ portrait })}><Portrait ruler={ruler} /></button>)}
          </div>
        </section>
        <section>
          <h3>{text.t("profile.banner")}</h3>
          <div class="sod-banners" role="radiogroup" aria-label={text.t("profile.banner")}>
            {BANNERS.map((banner, id) => {
              const open = isOpen(banner, merit);
              return (
                <button key={banner.key} type="button" role="radio" aria-checked={id === account.look.banner} aria-disabled={!open} onClick={() => { if (open) dress({ banner: id }); }}>
                  <Cloth banner={id} /><strong>{text.t(`banner.${banner.key}`)}</strong><small>{open ? <Icon name="check" /> : unlockName(text, banner)}</small>
                </button>
              );
            })}
          </div>
        </section>
        <section>
          <h3>{text.t("profile.bearing")}</h3>
          <Select label={text.t("profile.bearing")} hideLabel value={account.look.title} options={titles} onChange={(title) => dress({ title })} />
          <ul class="sod-closed-titles">{closed.map((title) => <li key={title.key}><span>{text.t(`title.${title.key}`)}</span><small>{unlockName(text, title)}</small></li>)}</ul>
        </section>
      </div>
    </Dialog>
  );
}

export function OwnProfile({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const { value, problem } = useLoaded(() => online.player(account.id));
  const [dressing, setDressing] = useState(false);
  if (!value) return <Pending problem={problem} />;
  // The account follows what is chosen in the wardrobe.
  const page = { ...value, profile: { ...value.profile, look: account.look, avatar: account.portrait } };
  return <><Page page={page}><Button icon="crown" onClick={() => setDressing(true)}>{text.t("profile.look")}</Button></Page>{dressing && <Wardrobe online={online} account={account} merit={meritOf(page)} onClose={() => setDressing(false)} />}</>;
}

function ProfileDialog({ online, person, onClose }: { online: OnlineApi; person: Someone; onClose: () => void }): JSX.Element {
  const text = useText();
  const { value: page, problem } = useLoaded(() => online.player(person.id), person.id);
  const account = online.account.value;
  return (
    <Dialog size="large" icon="crown" title={text.t("profile.open", { name: person.name })} onClose={onClose} footer={account && account.id !== person.id && <Conduct online={online} account={account} person={person} />}>
      {page ? <Page page={page} /> : <Pending problem={problem} />}
    </Dialog>
  );
}

/** A name that opens that player's page. */
export function PersonButton({ online, person, children }: { online: OnlineApi; person: Someone; children?: ComponentChildren }): JSX.Element {
  const [open, setOpen] = useState(false);
  return <><button type="button" class="sod-person" onClick={() => setOpen(true)}><bdi>{person.name}</bdi>{children}</button>{open && <ProfileDialog online={online} person={person} onClose={() => setOpen(false)} />}</>;
}
