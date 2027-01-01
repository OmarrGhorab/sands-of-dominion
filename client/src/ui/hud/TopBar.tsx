import type { ComponentChildren, JSX } from "preact";
import { GOODS, type GoodKey } from "../../generated/data";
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
  const { localization: text, togglePanel } = useHud();
  return (
    <Tooltip side="bottom" content={() => <><h3>{label}</h3>{children}</>}>
      <button type="button" class={`sod-resource${low ? " is-low" : ""}`} onClick={() => togglePanel(panel)}>
        <Icon name={icon} /><span class="sod-hidden">{label} </span><span class="sod-number">{value}</span>
        {low ? <Icon name="warning" class="sod-resource-warning" /> : change ? <small>{text.signed(change)}</small> : null}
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

function Time(): JSX.Element {
  const { model, clock, localization: text } = useHud();
  const paused = clock?.paused.value;
  return (
    <div class="sod-time">
      {clock && (
        <div class="sod-speed" role="group" aria-label={text.t("speed.label")}>
          <IconButton size="small" icon={paused ? "command.play" : "command.pause"} label={text.t(paused ? "speed.resume" : "speed.pause")} onClick={() => clock.setPaused(!paused)} active={paused} toggle />
          {SPEEDS.map((speed) => (
            <button key={speed} type="button" class="sod-speed-step" aria-pressed={!paused && clock.speed.value === speed} aria-label={text.t("speed.times", { speed })} onClick={() => { clock.setSpeed(speed); clock.setPaused(false); }}><span dir="ltr">{speed}×</span></button>
          ))}
        </div>
      )}
      <Tooltip side="bottom" content={() => <><h3>{text.t("time.title")}</h3><Row label={text.t("time.played")} value={text.duration(model.seconds)} /><Row label={text.t("time.weather")} value={text.t(WEATHER[model.weather & 3]!)} /></>}>
        <div class="sod-day" tabIndex={0} role="note"><Icon name="hourglass" /><span>{text.t("time.day", { day: model.day, season: text.t(SEASONS[model.season & 3]!) })}</span></div>
      </Tooltip>
    </div>
  );
}

function Watching(): JSX.Element {
  const { model, localization: text, nameOf } = useHud();
  return <div class="sod-watching"><Icon name="eye" /><Select label={text.t("spectate.watching")} hideLabel options={model.players().map((player) => ({ value: player.id, label: nameOf(player), art: <Emblem seat={player.id} personality={player.controller === 2 ? player.personality : undefined} /> }))} value={model.watched.value} onChange={(id) => { model.watched.value = id; }} /></div>;
}

export function TopBar(): JSX.Element | null {
  const { model, localization: text, menu } = useHud();
  const me = useMe();
  if (!me) return null;
  const food = totalFood(me);
  const foodChange = FOOD_IDS.reduce((sum, id) => sum + me.income[id]!, 0);
  return (
    <header class="sod-topbar">
      {model.spectating && <Watching />}
      <div class="sod-resources">
        {(["gold", "wood", "stone", "iron"] as const).map((good) => <GoodItem key={good} good={good} me={me} />)}
        <Item icon="food" label={text.t("resource.food")} value={text.number(food)} change={foodChange} low={me.population > 0 && me.foodDays < 2} panel="economy">
          {FOOD_IDS.map((id) => <Row key={id} label={text.good(id)} value={text.number(me.goods[id]!)} />)}
          <Row label={text.t("resource.lasts")} value={text.t("days", { count: me.foodDays })} tone={me.foodDays < 2 ? "is-bad" : undefined} />
        </Item>
        <GoodItem good="water" me={me} />
        <Item icon="population" label={text.t("people.population")} value={`\u2066${text.number(me.population)}/${text.number(me.housing)}\u2069`} low={me.population >= me.housing && me.housing > 0} panel="people">
          <Row label={text.t("people.housing")} value={text.number(me.housing)} />
          <Row label={text.t("people.unemployed")} value={text.number(me.unemployed)} />
          <Row label={text.t("people.openJobs")} value={text.number(me.jobs)} />
          <Row label={text.t("people.army")} value={text.number(me.army)} />
        </Item>
        <Item icon="happiness" label={text.t("people.happiness")} value={text.number(me.happiness)} low={me.happiness < 35} panel="people">
          {me.happinessParts.map((part, i) => (part ? <Row key={i} label={text.t(HAPPINESS_KEYS[i]!)} value={text.signed(part)} tone={part < 0 ? "is-bad" : "is-good"} /> : null))}
          <p class="sod-second">{text.t("people.happiness.more")}</p>
        </Item>
      </div>
      <Time />
      <div class="sod-corner"><IconButton icon="menu" label={text.t("menu.title")} keys="Esc" showKeys onClick={() => { menu.value = "pause"; }} /></div>
    </header>
  );
}
