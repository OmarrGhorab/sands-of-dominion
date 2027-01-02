import type { ComponentChildren, JSX } from "preact";
import { BALANCE, GOODS, NIGHT, type GoodKey } from "../../generated/data";
import { STORES } from "../../generated/interface";
import type { PlayerInfo } from "../../input/model";
import type { MessageKey } from "../../localization";
import { Emblem, Icon, IconButton, Select, Tooltip } from "../components";
import type { IconName } from "../icons";
import { FOODS, SPEEDS, useHud, useMe, type PanelName } from "./context";

const goodId = (key: GoodKey): number => GOODS.findIndex((good) => good.key === key);
const FOOD_IDS = FOODS.map(goodId);
export const totalFood = (player: PlayerInfo): number => FOOD_IDS.reduce((sum, id) => sum + player.goods[id]!, 0);

/** Below these the number turns red, before the engine raises its own warning. */
const LOW: Partial<Record<GoodKey, number>> = { gold: 50, wood: 10, stone: 10, iron: 10, water: 20 };

interface ItemProps { icon: IconName; label: string; value: string; change?: number; low?: boolean; panel: PanelName; children: ComponentChildren }

function Item({ icon, label, value, change, low, panel, children }: ItemProps): JSX.Element {
  const { localization: text, panel: open } = useHud();
  return (
    <Tooltip side="inline-end" content={() => <><h3>{label}</h3>{children}</>}>
      <button type="button" class={`sod-resource${low ? " is-low" : ""}`} onClick={() => { open.value = panel; }}>
        <Icon name={icon} /><span>{label}</span><b class="sod-number">{value}</b>
        {(low || change !== undefined) && <small>{low ? <Icon name="warning" /> : change ? text.signed(change) : null}</small>}
      </button>
    </Tooltip>
  );
}
export const Row = ({ label, value, tone }: { label: string; value: string; tone?: string | undefined }): JSX.Element => <p class="sod-tip-line"><span>{label}</span><b class={tone}>{value}</b></p>;

function GoodItem({ good, me }: { good: GoodKey; me: PlayerInfo }): JSX.Element {
  const { localization: text } = useHud();
  const id = goodId(good);
  const store = STORES.indexOf(GOODS[id]!.store as (typeof STORES)[number]);
  return (
    <Item icon={`good.${good}`} label={text.good(id)} value={text.number(me.goods[id]!)} change={me.income[id]!} low={me.goods[id]! < (LOW[good] ?? 0)} panel="economy">
      <Row label={text.t("resource.stock")} value={store < 0 ? text.number(me.goods[id]!) : text.t("resource.of", { have: me.goods[id]!, limit: me.capacity[store]! })} />
      <Row label={text.t("resource.perDay")} value={text.signed(me.income[id]!)} tone={me.income[id]! < 0 ? "is-bad" : "is-good"} />
      {good === "gold" ? <Row label={text.t("resource.upkeep")} value={text.signed(-me.upkeep)} /> : <Row label={text.t("resource.price")} value={text.number(me.prices[id]!)} />}
    </Item>
  );
}

export const HAPPINESS_KEYS: readonly MessageKey[] = ["happy.tax", "happy.ration", "happy.variety", "happy.housing", "happy.water", "happy.services", "happy.safety", "happy.jobs", "happy.casualties", "happy.health"];
const SEASONS = ["season.spring", "season.summer", "season.autumn", "season.winter"] as const;
const WEATHER = ["weather.clear", "weather.rain", "weather.sandstorm", "weather.drought"] as const;

/** Pause and speed, when this browser runs the world. */
export function Speed(): JSX.Element | null {
  const { clock, localization: text } = useHud();
  if (!clock) return null;
  const paused = clock.paused.value;
  return (
    <div class="sod-speed" role="group" aria-label={text.t("speed.label")}>
      <IconButton size="small" icon={paused ? "command.play" : "command.pause"} label={text.t(paused ? "speed.resume" : "speed.pause")} onClick={() => clock.setPaused(!paused)} active={paused} toggle />
      {SPEEDS.map((speed) => (
        <button key={speed} type="button" class="sod-speed-step" aria-pressed={!paused && clock.speed.value === speed} aria-label={text.t("speed.times", { speed })} onClick={() => { clock.setSpeed(speed); clock.setPaused(false); }}><span dir="ltr">{speed}×</span></button>
      ))}
    </div>
  );
}

/** How much of this day or this night is over, between 0 and 1. The first day is not as long as the others. */
function elapsed(seconds: number, left: number, dark: boolean): number {
  const days = dark ? NIGHT.days : Math.min(NIGHT.every_days - NIGHT.days, (seconds + left) / BALANCE.seconds_per_day);
  return Math.max(0, 1 - left / (days * BALANCE.seconds_per_day));
}

export function Day(): JSX.Element {
  const { model, clock, localization: text } = useHud();
  void model.frame.value;
  const speed = clock?.speed.value ?? 1;
  const dark = model.night > 0;
  const turn = model.nightTurn;
  return (
    <Tooltip side="bottom" content={() => (
      <>
        <h3>{text.t("time.title")}</h3>
        <Row label={text.t("time.played")} value={text.duration(model.seconds)} />
        {turn !== undefined && <Row label={text.t(dark ? "time.dawn" : "time.dusk")} value={text.duration(turn)} />}
        <Row label={text.t("time.weather")} value={text.t(WEATHER[model.weather & 3]!)} />
        {turn !== undefined && <p class="sod-second">{text.t("time.night.info")}</p>}
      </>
    )}>
      <div class={`sod-day${turn === undefined ? "" : dark ? " is-night" : " is-sunlit"}`} tabIndex={0} role="note" style={turn === undefined ? undefined : { "--gone": elapsed(model.seconds, turn, dark) }}>
        <Icon name={clock?.paused.value ? "paused" : turn === undefined ? "hourglass" : dark ? "moon" : "sun"} /><span>{text.t("time.day", { day: model.day, season: text.t(SEASONS[model.season & 3]!) })}</span>
        {speed > 1 && <b dir="ltr">{speed}×</b>}
        {turn !== undefined && <span class="sod-turn"><span class="sod-hidden">{text.t(dark ? "time.dawn" : "time.dusk")} </span><Icon name={dark ? "sun" : "moon"} /><span class="sod-number">{text.duration(turn)}</span></span>}
      </div>
    </Tooltip>
  );
}

/** Whose realm a spectator looks at. */
export function Watching(): JSX.Element | null {
  const { model, localization: text, nameOf } = useHud();
  if (!model.spectating) return null;
  return <div class="sod-watching"><Icon name="eye" /><Select label={text.t("spectate.watching")} hideLabel options={model.players().map((player) => ({ value: player.id, label: nameOf(player), art: <Emblem seat={player.id} personality={player.controller === 2 ? player.personality : undefined} /> }))} value={model.watched.value} onChange={(id) => { model.watched.value = id; }} /></div>;
}

function Food({ me }: { me: PlayerInfo }): JSX.Element {
  const { localization: text } = useHud();
  return (
    <Item icon="food" label={text.t("resource.food")} value={text.number(totalFood(me))} change={FOOD_IDS.reduce((sum, id) => sum + me.income[id]!, 0)} low={hungry(me)} panel="economy">
      {FOOD_IDS.map((id) => <Row key={id} label={text.good(id)} value={text.number(me.goods[id]!)} />)}
      <Row label={text.t("resource.lasts")} value={text.t("days", { count: me.foodDays })} tone={me.foodDays < 2 ? "is-bad" : undefined} />
    </Item>
  );
}
function Population({ me }: { me: PlayerInfo }): JSX.Element {
  const { localization: text } = useHud();
  return (
    <Item icon="population" label={text.t("people.population")} value={`\u2066${text.number(me.population)}/${text.number(me.housing)}\u2069`} low={crowded(me)} panel="people">
      <Row label={text.t("people.housing")} value={text.number(me.housing)} />
      <Row label={text.t("people.unemployed")} value={text.number(me.unemployed)} />
      <Row label={text.t("people.openJobs")} value={text.number(me.jobs)} />
      <Row label={text.t("people.army")} value={text.number(me.army)} />
    </Item>
  );
}
function Happiness({ me }: { me: PlayerInfo }): JSX.Element {
  const { localization: text } = useHud();
  return (
    <Item icon="happiness" label={text.t("people.happiness")} value={text.number(me.happiness)} low={unhappy(me)} panel="people">
      {me.happinessParts.map((part, i) => (part ? <Row key={i} label={text.t(HAPPINESS_KEYS[i]!)} value={text.signed(part)} tone={part < 0 ? "is-bad" : "is-good"} /> : null))}
      <p class="sod-second">{text.t("people.happiness.more")}</p>
    </Item>
  );
}
const hungry = (me: PlayerInfo): boolean => me.population > 0 && me.foodDays < 2;
const crowded = (me: PlayerInfo): boolean => me.population >= me.housing && me.housing > 0;
const unhappy = (me: PlayerInfo): boolean => me.happiness < 35;

/** Everything the realm lives on, as the first column of the bag. */
export function Stores({ me }: { me: PlayerInfo }): JSX.Element {
  return (
    <div class="sod-resources">
      {(["gold", "wood", "stone", "iron"] as const).map((good) => <GoodItem key={good} good={good} me={me} />)}
      <Food me={me} /><GoodItem good="water" me={me} /><Population me={me} /><Happiness me={me} />
    </div>
  );
}

/** Only what hurts the realm right now. Nothing while all is well. */
export function Shortages(): JSX.Element | null {
  const me = useMe();
  // An army before foreign walls has no stores.
  if (!me?.alive || useHud().battle?.attack) return null;
  return (
    <div class="sod-resources is-short">
      {me.goods[0]! < LOW.gold! && <GoodItem good="gold" me={me} />}
      {hungry(me) && <Food me={me} />}
      {me.goods[goodId("water")]! < LOW.water! && <GoodItem good="water" me={me} />}
      {crowded(me) && <Population me={me} />}
      {unhappy(me) && <Happiness me={me} />}
    </div>
  );
}
