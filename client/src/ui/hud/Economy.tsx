import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { BALANCE, BUILDINGS, GOODS } from "../../generated/data";
import { BuildingFlag, STORES } from "../../generated/interface";
import { centerOf, has, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import type { MessageKey } from "../../localization";
import { Button, Icon, ProgressBar, Segmented, Tabs } from "../components";
import { buildingIcon, goodIcon, type IconName } from "../icons";
import { HAPPINESS_KEYS, Row, totalFood } from "./TopBar";
import { useHud, useMe } from "./context";

const TAX_KEYS = ["tax.0", "tax.1", "tax.2", "tax.3", "tax.4"] as const;
const RATION_KEYS = ["ration.0", "ration.1", "ration.2", "ration.3", "ration.4"] as const;

export function TaxControl({ level }: { level: number }): JSX.Element {
  const { localization: text, orders } = useHud();
  return (
    <div class="sod-policy">
      <Segmented label={text.t("tax.label")} value={level} options={TAX_KEYS.map((key, value) => ({ value, label: text.t(key) }))} onChange={(next) => void orders.send(commands.setTax(next))} />
      <p class="sod-second">{text.t("policy.mood", { value: text.signed(BALANCE.tax_happiness[level] ?? 0) })}</p>
    </div>
  );
}
export function RationControl({ level }: { level: number }): JSX.Element {
  const { localization: text, orders } = useHud();
  return (
    <div class="sod-policy">
      <Segmented label={text.t("ration.label")} value={level} options={RATION_KEYS.map((key, value) => ({ value, label: text.t(key) }))} onChange={(next) => void orders.send(commands.setRation(next))} />
      <p class="sod-second">{text.t("policy.mood", { value: text.signed(BALANCE.ration_happiness[level] ?? 0) })}</p>
    </div>
  );
}

const IDLE = BuildingFlag.noWorkers | BuildingFlag.noInput | BuildingFlag.storageFull | BuildingFlag.noResource;
const STORE_KEYS = ["store.warehouse", "store.granary", "store.cistern", "store.armory"] as const;

function Goods({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, renderer, localization: text } = useHud();
  const idle = new Map<number, number>();
  for (const building of model.buildings((_, owner) => owner === me.id)) if (has(building.flags, IDLE)) idle.set(building.kind, (idle.get(building.kind) ?? 0) + 1);
  return (
    <>
      {!model.spectating && <div class="sod-columns"><TaxControl level={me.tax} /><RationControl level={me.ration} /></div>}
      <div class="sod-stores">
        <section class="sod-store">
          <h3>{text.t("store.treasury")}</h3>
          <ul class="sod-goods"><li><Icon name="good.gold" /><span>{text.good(0)}</span><b class="sod-number">{text.number(me.goods[0]!)}</b><small class={me.income[0]! < 0 ? "is-bad" : ""}>{text.signed(me.income[0]!)}</small></li></ul>
          <Row label={text.t("resource.upkeep")} value={text.signed(-me.upkeep)} />
        </section>
        {STORES.map((store, index) => {
          const goods = GOODS.flatMap((good, id) => (good.store === store ? [id] : []));
          const used = goods.reduce((sum, id) => sum + me.goods[id]!, 0);
          const capacity = me.capacity[index]!;
          return (
            <section key={store} class="sod-store">
              <h3>{text.t(STORE_KEYS[index]!)}<small class="sod-number">{text.t("resource.of", { have: used, limit: capacity })}</small></h3>
              <ProgressBar thin label={text.t(STORE_KEYS[index]!)} value={used} max={capacity} tone={used >= capacity ? "danger" : "action"} />
              <ul class="sod-goods">{goods.map((id) => <li key={id} class={me.goods[id] ? "" : "is-empty"}><Icon name={goodIcon(id)} /><span>{text.good(id)}</span><b class="sod-number">{text.number(me.goods[id]!)}</b><small class={me.income[id]! < 0 ? "is-bad" : ""}>{me.income[id] ? text.signed(me.income[id]!) : ""}</small></li>)}</ul>
            </section>
          );
        })}
      </div>
      {idle.size > 0 && <section><h3>{text.t("economy.idle")}</h3><ul class="sod-chips">{[...idle].map(([kind, count]) => <li key={kind}><Button size="small" icon={buildingIcon(kind)} onClick={() => selectNextIdle(kind)}>{text.building(kind)} {text.number(count)}</Button></li>)}</ul></section>}
    </>
  );

  /** Steps through the idle buildings of one kind, so each click shows the next problem. */
  function selectNextIdle(kind: number): void {
    const list = model.buildings((k, owner) => k === kind && owner === me.id).filter((one) => has(one.flags, IDLE));
    const at = list.findIndex((one) => one.id === model.selection.peek().building);
    const next = list[(at + 1) % list.length];
    if (!next) return;
    model.select([], next.id);
    const { x, y } = centerOf(next, BUILDINGS[kind]!.size);
    renderer.camera.moveTo(x, y);
  }
}

const HAPPINESS_ICONS: readonly IconName[] = ["good.gold", "food", "good.fruit", "building.house", "good.water", "building.mosque", "command.guard", "jobs", "casualties", "unit.medic"];

function People({ me }: { me: PlayerInfo }): JSX.Element {
  const { localization: text } = useHud();
  const trend: MessageKey = me.happiness >= BALANCE.happiness_arrive ? "people.arriving" : me.happiness < BALANCE.happiness_leave ? "people.leaving" : "people.steady";
  return (
    <div class="sod-columns is-wide">
      <section>
        <h3>{text.t("people.happiness")}</h3>
        <div class="sod-mood"><b class="sod-number">{text.number(me.happiness)}</b><div><ProgressBar label={text.t("people.happiness")} value={me.happiness} max={100} /><p>{text.t(trend)}</p></div></div>
        <ul class="sod-parts">
          {me.happinessParts.map((part, i) => (
            <li key={i}>
              <Icon name={HAPPINESS_ICONS[i]!} /><span><strong>{text.t(HAPPINESS_KEYS[i]!)}</strong><small>{text.t(`${HAPPINESS_KEYS[i]!}.info` as MessageKey)}</small></span>
              <span class={`sod-part-bar${part < 0 ? " is-negative" : ""}`} aria-hidden="true"><i style={{ inlineSize: `${Math.min(50, Math.abs(part) * 1.6)}%` }} /></span>
              <b class={`sod-number${part < 0 ? " is-bad" : part > 0 ? " is-good" : ""}`}>{text.signed(part)}</b>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>{text.t("people.population")}</h3>
        <div class="sod-table">
          <Row label={text.t("people.population")} value={text.number(me.population)} /><Row label={text.t("people.housing")} value={text.number(me.housing)} />
          <Row label={text.t("people.unemployed")} value={text.number(me.unemployed)} /><Row label={text.t("people.openJobs")} value={text.number(me.jobs)} /><Row label={text.t("people.army")} value={text.number(me.army)} />
          <Row label={text.t("resource.food")} value={text.number(totalFood(me))} /><Row label={text.t("resource.lasts")} value={text.t("days", { count: me.foodDays })} tone={me.foodDays < 2 ? "is-bad" : undefined} />
        </div>
        {([["people.health", me.health], ["people.security", me.security], ["people.productivity", me.productivity]] as const).map(([label, value]) => <div key={label} class="sod-meter"><span>{text.t(label)}</span><b class="sod-number">{text.percent(value)}</b><ProgressBar thin label={text.t(label)} value={value} max={100} /></div>)}
      </section>
    </div>
  );
}

const AMOUNTS = [10, 50, 100] as const;

function Trade({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, orders, localization: text } = useHud();
  const [amount, setAmount] = useState<number>(10);
  const market = BUILDINGS.findIndex((def) => def.role === "market");
  const open = model.buildings((kind, owner) => kind === market && owner === me.id).length > 0;
  const closed = open ? undefined : text.t("trade.noMarket");
  return (
    <>
      <div class="sod-trade-head"><Segmented label={text.t("trade.amount")} value={amount} options={AMOUNTS.map((value) => ({ value, label: text.number(value) }))} onChange={setAmount} /><p class="sod-second">{closed ?? text.t("trade.spread", { value: BALANCE.market_spread_percent })}</p></div>
      <ul class="sod-trade">
        {GOODS.map((good, id) => good.key !== "gold" && (
          <li key={good.key}>
            <Icon name={goodIcon(id)} /><strong>{text.good(id)}</strong><span class="sod-number">{text.number(me.goods[id]!)}</span>
            <span class="sod-price"><Icon name="good.gold" /><b class="sod-number">{text.number(me.prices[id]!)}</b><small>{text.t("trade.per")}</small></span>
            <Button size="small" disabled={!open || me.goods[id]! < amount} hint={closed ?? (me.goods[id]! < amount ? text.t("trade.notEnough") : undefined)} onClick={() => void orders.send(commands.trade(id, -amount))}>{text.t("trade.sell")}</Button>
            <Button size="small" disabled={!open} hint={closed} onClick={() => void orders.send(commands.trade(id, amount))}>{text.t("trade.buy")}</Button>
          </li>
        ))}
      </ul>
    </>
  );
}

export function EconomyPanel({ tab }: { tab: "economy" | "people" | "trade" }): JSX.Element | null {
  const { model, panel, localization: text } = useHud();
  const me = useMe();
  if (!me) return null;
  const tabs = [{ id: "economy", label: text.t("panel.goods"), icon: "storage" }, { id: "people", label: text.t("panel.people"), icon: "population" }, { id: "trade", label: text.t("panel.trade"), icon: "trade" }] as const;
  return <Tabs label={text.t("panel.economy")} tabs={model.spectating ? tabs.slice(0, 2) : tabs} value={tab} onChange={(next) => { panel.value = next; }}>{tab === "economy" ? <Goods me={me} /> : tab === "people" ? <People me={me} /> : <Trade me={me} />}</Tabs>;
}
