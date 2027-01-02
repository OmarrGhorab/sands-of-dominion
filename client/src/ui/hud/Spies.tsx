import type { JSX } from "preact";
import { BUILDINGS, SPIES } from "../../generated/data";
import { Command, Controller, Fate, NEUTRAL, SpyState, SpyTask, TICKS_PER_SECOND } from "../../generated/interface";
import { FULL, isNomad, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import type { MessageKey } from "../../localization";
import { Button, Emblem, Icon, Toggle } from "../components";
import type { IconName } from "../icons";
import { Reserved } from "./Offices";
import { Row } from "./Stores";
import { useHud } from "./context";

/** In the order of `SpyTask`. */
export const TASKS = [
  { task: SpyTask.gate, key: "gate", icon: "building.gatehouse" }, { task: SpyTask.well, key: "well", icon: "building.well" }, { task: SpyTask.plans, key: "plans", icon: "research" },
] as const satisfies readonly { task: SpyTask; key: string; icon: IconName }[];
const STATES: Partial<Record<SpyState, MessageKey>> = {
  [SpyState.road]: "spies.road", [SpyState.inside]: "spies.inside", [SpyState.ready]: "spies.ready", [SpyState.signed]: "spies.signed", [SpyState.open]: "spies.open", [SpyState.back]: "spies.back",
};
const FATES = [{ fate: Fate.hang, key: "hang", icon: "casualties" }, { fate: Fate.sayWeak, key: "weak", icon: "morale" }, { fate: Fate.sayStrong, key: "strong", icon: "army" }] as const;

/** Rulers whom one can spy on: everybody with a castle who is not on one's own side. */
export const useRivals = (me: PlayerInfo): PlayerInfo[] => useHud().model.players().filter((player) => player.alive && player.team !== me.team && !isNomad(player));
/** What waits for a decision: spies in the dungeon and spies at a gate. */
export const openSpyMatters = (players: readonly PlayerInfo[]): number => players.filter((player) => player.alive && (player.captive || player.plot.state === SpyState.ready)).length;

function Rival({ player, me, tavern }: { player: PlayerInfo; me: PlayerInfo; tavern: boolean }): JSX.Element {
  const { model, orders, localization: text, nameOf } = useHud();
  const { plot, captive, report } = player;
  const now = model.view!.tick;
  const left = (until: number): string => text.duration(Math.max(0, until - now) / TICKS_PER_SECOND);
  const openFor = text.t("seconds", { count: SPIES.gate_seconds });
  const gateKnown = model.buildings((kind, owner) => owner === player.id && BUILDINGS[kind]!.key === "gatehouse").length > 0;
  const blocked = (task: SpyTask): string | undefined => (!tavern ? text.t("spies.needsTavern") : task === SpyTask.gate && !gateKnown ? text.t("spies.needsGate") : me.goods[0]! < SPIES.price[task]! ? text.t("reject.tooExpensive") : undefined);
  const state = STATES[plot.state];
  const prey = report && model.players().find((one) => one.id === report.prey);
  const name = nameOf(player);
  return (
    <li class="sod-neighbour sod-rival">
      <Emblem seat={player.id} personality={player.controller === Controller.computer ? player.personality : undefined} />
      <div class="sod-neighbour-name">
        <h3>{name}</h3>
        {state && <p class="sod-relation"><Icon name={TASKS[plot.task]!.icon} />{text.t(`spies.${TASKS[plot.task]!.key}`)}</p>}
        <p class="sod-second">{text.t(state ?? "spies.nobody", { time: left(plot.until) })}</p>
      </div>
      {captive && (
        <div class="sod-captive">
          <p><Icon name="alarm" /><span><strong>{text.t("spies.captive", { name })}</strong> {text.t("spies.captive.info", { task: text.t(`spies.${TASKS[captive.task]!.key}`), time: left(captive.escape) })}</span></p>
          <div class="sod-choices">
            {FATES.map(({ fate, key, icon }) => <div key={key}><Button size="small" icon={icon} variant={fate === Fate.hang ? "danger" : "secondary"} onClick={() => void orders.send(commands.judgeSpy(player.id, fate))}>{text.t(`spies.${key}`)}</Button><small>{text.t(`spies.${key}.info`, { name, time: text.t("days", { count: SPIES.fear_days }) })}</small></div>)}
          </div>
        </div>
      )}
      {plot.state === SpyState.none ? (
        <div class="sod-choices">
          {TASKS.map(({ task, key, icon }) => {
            const reason = blocked(task);
            return <div key={key}><Button size="small" icon={icon} disabled={reason !== undefined} hint={reason} onClick={() => void orders.send(commands.sendSpy(player.id, task))}>{text.t(`spies.${key}`)}</Button><small><span class={`sod-price${me.goods[0]! < SPIES.price[task]! ? " is-missing" : ""}`}><Icon name="good.gold" /><b class="sod-number">{text.number(SPIES.price[task]!)}</b></span> {text.t(`spies.${key}.info`, { time: openFor, value: SPIES.spoiled_percent })}</small></div>;
          })}
        </div>
      ) : plot.state !== SpyState.back && (
        <div class="sod-neighbour-actions">
          {plot.state === SpyState.ready && <Button size="small" variant="primary" icon="building.gatehouse" hint={text.t("spies.sign.info", { time: openFor })} onClick={() => void orders.send(commands.signSpy(player.id, true))}>{text.t("spies.sign")}</Button>}
          {plot.state === SpyState.signed && <Button size="small" icon="hourglass" onClick={() => void orders.send(commands.signSpy(player.id, false))}>{text.t("spies.wait")}</Button>}
          <Button size="small" variant="quiet" onClick={() => void orders.send(commands.recallSpy(player.id))}>{text.t("spies.recall")}</Button>
        </div>
      )}
      {report && (
        <div class="sod-report">
          <h4>{text.t("spies.report", { time: text.duration((now - report.tick) / TICKS_PER_SECOND) })}</h4>
          <div class="sod-facts">
            <Row label={text.t("people.army")} value={text.number(report.army)} /><Row label={text.t("people.population")} value={text.number(report.people)} />
            <Row label={text.good(0)} value={text.number(report.gold)} /><Row label={text.t("spies.report.food")} value={text.number(report.food)} />
            <Row label={text.t("people.happiness")} value={text.number(report.mood)} />
            {report.prey !== NEUTRAL && prey && <Row label={text.t("spies.report.prey")} value={prey.id === me.id ? text.t("spies.report.you") : nameOf(prey)} />}
          </div>
          <p class="sod-second">{text.t("spies.report.doubt")}</p>
        </div>
      )}
    </li>
  );
}

/** Whom one has hired, whom one has caught, and what they told. */
export function Spies({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, orders, localization: text } = useHud();
  const rivals = useRivals(me);
  const tavern = model.buildings((kind, owner) => owner === me.id && BUILDINGS[kind]!.key === "tavern").some((one) => one.progress >= FULL && one.workers > 0);
  return (
    <Reserved command={Command.spy}>
      <p>{text.t("spies.info")}</p>
      <div class="sod-watch"><Toggle label={text.t("spies.watch")} info={text.t("spies.watch.info", { value: SPIES.watch_gold_per_day })} checked={me.watch} onChange={(on) => void orders.send(commands.setWatch(on))} /></div>
      {rivals.length ? <ul class="sod-neighbours">{rivals.map((player) => <Rival key={player.id} player={player} me={me} tavern={tavern} />)}</ul> : <p class="sod-empty">{text.t("diplomacy.alone")}</p>}
    </Reserved>
  );
}
