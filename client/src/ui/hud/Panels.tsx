import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { BUILDINGS, RAIDS, TECHNOLOGIES, UNITS, type TechnologyDef } from "../../generated/data";
import { Controller, Diplomacy, Relation } from "../../generated/interface";
import { FULL, isNomad, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import type { MessageKey } from "../../localization";
import { Button, CostLine, CostList, Dialog, Emblem, Icon, missing, ProgressBar, Segmented, Tooltip } from "../components";
import { technologyIcon, unitIcon, type IconName } from "../icons";
import { RECKONING } from "../screens/skirmish";
import { EconomyPanel } from "./Economy";
import { Row } from "./TopBar";
import { useHud, useMe, type Objective, type PanelName } from "./context";

function MilitaryPanel(): JSX.Element | null {
  const { model, input, localization: text } = useHud();
  const me = useMe();
  if (!me) return null;
  const army = [...Map.groupBy(model.units((kind, owner) => owner === me.id && UNITS[kind]!.class !== "civilian"), (unit) => unit.kind)].sort(([a], [b]) => a - b);
  return (
    <>
      <div class="sod-stat-row">
        {([["people.army", me.army], ["military.upkeep", me.upkeep], ["military.kills", me.kills], ["military.losses", me.losses], ["military.buildingsLost", me.buildingsLost]] as const).map(([label, value]) => <div key={label} class="sod-stat"><b class="sod-number">{text.number(value)}</b><span>{text.t(label)}</span></div>)}
      </div>
      {army.length === 0 ? <p class="sod-empty">{text.t("military.none")}</p> : (
        <ul class="sod-army">
          {army.map(([kind, units]) => {
            const health = units.reduce((sum, unit) => sum + unit.hp, 0) / units.length;
            const body = <><Icon name={unitIcon(kind)} /><strong>{text.unit(kind)}</strong><b class="sod-number">{text.number(units.length)}</b><ProgressBar thin label={text.t("unit.health")} value={health} max={FULL} /></>;
            return <li key={kind}>{model.spectating ? <div class="sod-army-row">{body}</div> : <button type="button" class="sod-army-row" onClick={() => { model.select(units.map((unit) => unit.id)); input.focusSelection(); }}>{body}</button>}</li>;
          })}
        </ul>
      )}
      {!model.spectating && army.length > 0 && <Button icon="army" onClick={() => input.run("selectArmy")}>{text.t("military.selectAll")}</Button>}
    </>
  );
}

const RELATIONS: readonly { key: MessageKey; icon: IconName; tone: string }[] = [
  { key: "relation.war", icon: "army", tone: "is-bad" }, { key: "relation.ceasefire", icon: "hourglass", tone: "is-warning" }, { key: "relation.peace", icon: "command.stop", tone: "" }, { key: "relation.allied", icon: "link", tone: "is-good" },
];
const OFFER_KEYS: Partial<Record<number, MessageKey>> = { [Diplomacy.offerCeasefire]: "offer.ceasefire", [Diplomacy.offerPeace]: "offer.peace", [Diplomacy.offerAlliance]: "offer.alliance" };
const GIFTS = [50, 100, 250] as const;

function Neighbour({ player, me, gift, place }: { player: PlayerInfo; me: PlayerInfo; gift: number; place?: number }): JSX.Element {
  const { model, orders, localization: text, nameOf } = useHud();
  const computer = player.controller === Controller.computer;
  const relation = RELATIONS[player.relation] ?? RELATIONS[0]!;
  const offer = OFFER_KEYS[player.offer];
  const say = (action: Diplomacy, gold?: number) => (): void => void orders.send(commands.diplomacy(player.id, action, gold));
  const ally = player.team === me.team;
  return (
    <li class={`sod-neighbour${player.alive ? "" : " is-defeated"}${player.id === me.id ? " is-me" : ""}`}>
      <Emblem seat={player.id} personality={computer ? player.personality : undefined} />
      <div class="sod-neighbour-name">
        <h3>{place !== undefined && <b class="sod-number">{text.number(place)}. </b>}{nameOf(player)}</h3><p class="sod-second">{computer ? text.lordTitle(player.personality) : text.t("diplomacy.human")}</p>
        {(place === undefined || !player.alive) && <p class={`sod-relation ${player.alive ? relation.tone : ""}`}><Icon name={player.alive ? relation.icon : "skull"} />{text.t(!player.alive ? "diplomacy.defeated" : ally ? "diplomacy.team" : relation.key)}</p>}
      </div>
      {!isNomad(player) && <div class="sod-neighbour-figures">{place !== undefined && <div class="sod-stat"><b class="sod-number">{text.number(player.conquests)}</b><span>{text.t("standing.conquests")}</span></div>}<div class="sod-stat"><b class="sod-number">{text.number(player.score)}</b><span>{text.t("diplomacy.score")}</span></div></div>}
      {player.alive && !ally && !isNomad(player) && !model.spectating && place === undefined && (
        <div class="sod-neighbour-actions">
          {offer && <div class="sod-offer"><span>{text.t(offer)}</span><Button size="small" variant="primary" onClick={say(Diplomacy.accept)}>{text.t("diplomacy.accept")}</Button><Button size="small" onClick={say(Diplomacy.reject)}>{text.t("diplomacy.reject")}</Button></div>}
          {player.relation === Relation.war && <Button size="small" onClick={say(Diplomacy.offerCeasefire)}>{text.t("diplomacy.ceasefire")}</Button>}
          {player.relation !== Relation.peace && player.relation !== Relation.allied && <Button size="small" onClick={say(Diplomacy.offerPeace)}>{text.t("diplomacy.peace")}</Button>}
          {player.relation !== Relation.allied && <Button size="small" onClick={say(Diplomacy.offerAlliance)}>{text.t("diplomacy.alliance")}</Button>}
          <Button size="small" icon="good.gold" disabled={me.goods[0]! < gift} hint={me.goods[0]! < gift ? text.t("reject.tooExpensive") : undefined} onClick={say(Diplomacy.sendTribute, gift)}>{text.t("diplomacy.tribute", { value: gift })}</Button>
          {player.relation !== Relation.war && <Button size="small" variant="danger" onClick={say(Diplomacy.declareWar)}>{text.t("diplomacy.war")}</Button>}
        </div>
      )}
    </li>
  );
}

function DiplomacyPanel(): JSX.Element | null {
  const { model, localization: text } = useHud();
  const me = useMe();
  const [gift, setGift] = useState<number>(100);
  if (!me) return null;
  // Nobody makes friends under the reckoning. What counts there is who stands where.
  if (model.reckoning !== undefined) {
    return (
      <>
        <p>{text.t("reckoning.info", RECKONING)}</p>
        <ol class="sod-neighbours is-ranking">{model.standings().map(({ player, place }) => <Neighbour key={player.id} player={player} me={me} gift={gift} place={place} />)}</ol>
      </>
    );
  }
  const others = model.players().filter((player) => player.id !== me.id || model.spectating);
  return (
    <>
      {!model.spectating && others.length > 0 && <Segmented label={text.t("diplomacy.gift")} value={gift} options={GIFTS.map((value) => ({ value, label: text.number(value) }))} onChange={setGift} />}
      {others.length ? <ul class="sod-neighbours">{others.map((player) => <Neighbour key={player.id} player={player} me={me} gift={gift} />)}</ul> : <p class="sod-empty">{text.t("diplomacy.alone")}</p>}
    </>
  );
}

function Technology({ def, id, me, hasPlace }: { def: TechnologyDef; id: number; me: PlayerInfo; hasPlace: boolean }): JSX.Element {
  const { model, orders, localization: text } = useHud();
  const known = (key: string): boolean => (me.technologies & (1 << TECHNOLOGIES.findIndex((one) => one.key === key))) !== 0;
  const done = known(def.key);
  const running = me.researching === id && !done;
  const needs = def.requires && !known(def.requires) ? text.t("research.needs", { name: text.technology(TECHNOLOGIES.findIndex((one) => one.key === def.requires)) }) : undefined;
  const place = hasPlace ? undefined : text.t("research.needs", { name: text.building(BUILDINGS.findIndex((one) => one.key === def.at)) });
  const poor = missing(def.cost, me.goods).length > 0;
  const blocked = needs ?? place ?? (me.researching >= 0 && !running ? text.t("research.busy") : poor ? text.t("reject.tooExpensive") : undefined);
  return (
    <li class={`sod-technology${done ? " is-done" : running ? " is-running" : blocked ? " is-locked" : ""}${def.requires ? " is-child" : ""}`}>
      <Tooltip content={() => <><h3>{text.technology(id)}</h3><p>{text.technologyInfo(id).replace("{value}", text.number(def.value))}</p><CostList cost={def.cost} stock={me.goods} /><Row label={text.t("research.time")} value={text.t("seconds", { count: def.seconds })} /></>}>
        <span class="sod-technology-icon" tabIndex={0} role="img" aria-label={text.technology(id)}><Icon name={technologyIcon(id)} /></span>
      </Tooltip>
      <div><strong>{text.technology(id)}</strong><small>{text.technologyInfo(id).replace("{value}", text.number(def.value))}</small>{running && <ProgressBar thin tone="action" label={text.t("research.progress")} value={me.researchProgress} max={FULL} />}</div>
      {done ? <span class="sod-technology-done"><Icon name="check" />{text.t("research.done")}</span> : !running && !model.spectating && <div class="sod-technology-buy"><CostLine cost={def.cost} stock={me.goods} /><Button size="small" variant="primary" disabled={blocked !== undefined} hint={blocked} onClick={() => void orders.send(commands.research(id))}>{text.t("research.start")}</Button></div>}
    </li>
  );
}

function ResearchPanel(): JSX.Element | null {
  const { model, localization: text } = useHud();
  const me = useMe();
  if (!me) return null;
  return (
    <div class="sod-columns is-wide">
      {(["school", "military_academy"] as const).map((place) => {
        const kind = BUILDINGS.findIndex((def) => def.key === place);
        const built = model.buildings((k, owner) => k === kind && owner === me.id).some((building) => building.progress >= FULL);
        return <section key={place}><h3><Icon name={`building.${place}`} />{text.building(kind)}{!built && <small>{text.t("research.notBuilt")}</small>}</h3><ul class="sod-technologies">{TECHNOLOGIES.map((def, id) => def.at === place && <Technology key={def.key} def={def} id={id} me={me} hasPlace={built} />)}</ul></section>;
      })}
    </div>
  );
}

/** The mission's goals, or one line per living enemy in a skirmish. */
export function useObjectives(): readonly Objective[] {
  const { model, objectives, localization: text, nameOf } = useHud();
  const me = useMe();
  if (objectives) return objectives.value;
  return model.players().filter((player) => me && player.team !== me.team).map((player) => ({ id: String(player.id), text: isNomad(player) ? text.t("objective.raids", { n: player.score, limit: RAIDS.waves }) : text.t("objective.defeat", { name: nameOf(player) }), done: !player.alive }));
}
function ObjectivesPanel(): JSX.Element {
  const { localization: text } = useHud();
  const goals = useObjectives();
  if (!goals.length) return <p class="sod-empty">{text.t("objective.none")}</p>;
  return <ul class="sod-goals">{goals.map((goal) => <li key={goal.id} class={goal.failed ? "is-failed" : goal.done ? "is-done" : ""}><span class="sod-checkbox-box"><Icon name={goal.failed ? "cross" : goal.done ? "check" : "objectives"} /></span><span>{goal.text}{goal.optional && <small>{text.t("objective.optional")}</small>}</span></li>)}</ul>;
}

const PANELS: Record<PanelName, { title: MessageKey; icon: IconName }> = {
  economy: { title: "panel.economy", icon: "scales" }, people: { title: "panel.economy", icon: "scales" }, trade: { title: "panel.economy", icon: "scales" }, military: { title: "panel.military", icon: "army" },
  diplomacy: { title: "panel.diplomacy", icon: "diplomacy" }, research: { title: "panel.research", icon: "research" }, objectives: { title: "panel.objectives", icon: "objectives" },
};

const STANDINGS: { title: MessageKey; icon: IconName } = { title: "panel.standings", icon: "trophy" };

/** The one open information window. The world stays playable behind it. */
export function PanelWindow(): JSX.Element | null {
  const { panel, model, localization: text } = useHud();
  const open = panel.value;
  if (!open) return null;
  const { title, icon } = open === "diplomacy" && model.reckoning !== undefined ? STANDINGS : PANELS[open];
  return (
    <div class="sod-panel-window">
      <Dialog key={title} modal={false} size={open === "objectives" ? "small" : "large"} title={text.t(title)} icon={icon} onClose={() => { panel.value = undefined; }}>
        {open === "economy" || open === "people" || open === "trade" ? <EconomyPanel tab={open} /> : open === "military" ? <MilitaryPanel /> : open === "diplomacy" ? <DiplomacyPanel /> : open === "research" ? <ResearchPanel /> : <ObjectivesPanel />}
      </Dialog>
    </div>
  );
}
