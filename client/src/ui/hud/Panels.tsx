import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { BUILDINGS, PERSONALITIES, RAIDS, TECHNOLOGIES, UNITS, type TechnologyDef } from "../../generated/data";
import { TERMS } from "../../game/ends";
import { Command, Controller, Diplomacy, Relation } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { FULL, isNomad, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import type { MessageKey } from "../../localization";
import { Button, CostLine, CostList, Emblem, Feeling, Icon, IconButton, missing, Portrait, ProgressBar, ScrollArea, Segmented, Tabs, Tooltip, UnitArt } from "../components";
import { technologyIcon, type IconName } from "../icons";
import { Build } from "./BuildMenu";
import { Recruits } from "./BuildingPanel";
import { Goods, People, Trade } from "./Economy";
import { Reserved } from "./Offices";
import { PleaAnswer } from "./Plea";
import { Row, Speed, Stores, Watching } from "./Stores";
import { useHud, useMe, type Objective, type PanelName } from "./context";

/** Each kind of soldier the realm has. A click takes them in hand and goes there. */
function ArmyList({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, input, panel, localization: text } = useHud();
  const army = [...Map.groupBy(model.units((kind, owner) => owner === me.id && UNITS[kind]!.class !== "civilian"), (unit) => unit.kind)].sort(([a], [b]) => a - b);
  if (army.length === 0) return <p class="sod-empty">{text.t("military.none")}</p>;
  const go = (act: () => void): void => { act(); input.focusSelection(); panel.value = undefined; };
  return (
    <>
      <ul class="sod-army">
        {army.map(([kind, units]) => {
          const health = units.reduce((sum, unit) => sum + unit.hp, 0) / units.length;
          const body = <><UnitArt kind={kind} /><strong>{text.unit(kind)}</strong><b class="sod-number">{text.number(units.length)}</b><ProgressBar thin label={text.t("unit.health")} value={health} max={FULL} /></>;
          return <li key={kind}>{model.spectating ? <div class="sod-army-row">{body}</div> : <button type="button" class="sod-army-row" onClick={() => go(() => model.select(units.map((unit) => unit.id)))}>{body}</button>}</li>;
        })}
      </ul>
      {!model.spectating && <Button size="small" icon="army" onClick={() => go(() => input.run("selectArmy"))}>{text.t("military.selectAll")}</Button>}
    </>
  );
}

function Army({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, localization: text } = useHud();
  return (
    <>
      <div class="sod-stat-row">
        {([["people.army", me.army], ["military.upkeep", me.upkeep], ["military.kills", me.kills], ["military.losses", me.losses], ["military.buildingsLost", me.buildingsLost]] as const).map(([label, value]) => <div key={label} class="sod-stat"><b class="sod-number">{text.number(value)}</b><span>{text.t(label)}</span></div>)}
      </div>
      {!model.spectating && <Reserved command={Command.recruit}>{BUILDINGS.map((def, kind) => def.trains && <Recruits key={def.key} kind={kind} me={me} />)}</Reserved>}
    </>
  );
}

const RELATIONS: readonly { key: MessageKey; icon: IconName; tone: string }[] = [
  { key: "relation.war", icon: "army", tone: "is-bad" }, { key: "relation.ceasefire", icon: "hourglass", tone: "is-warning" }, { key: "relation.peace", icon: "diplomacy", tone: "" }, { key: "relation.allied", icon: "alliance", tone: "is-good" },
];
const OFFER_KEYS: Partial<Record<number, MessageKey>> = { [Diplomacy.offerCeasefire]: "offer.ceasefire", [Diplomacy.offerPeace]: "offer.peace", [Diplomacy.offerAlliance]: "offer.alliance", [Diplomacy.begMercy]: "offer.mercy" };
const GIFTS = [50, 100, 250] as const;

function Neighbour({ player, me, gift, place }: { player: PlayerInfo; me: PlayerInfo; gift: number; place?: number }): JSX.Element {
  const { model, orders, localization: text, nameOf, titleOf } = useHud();
  const computer = player.controller === Controller.computer;
  const relation = RELATIONS[player.relation] ?? RELATIONS[0]!;
  const offer = OFFER_KEYS[player.offer];
  const say = (action: Diplomacy, gold?: number) => (): void => void orders.send(commands.diplomacy(player.id, action, gold));
  const ally = player.team === me.team;
  return (
    <li class={`sod-neighbour${player.alive ? "" : " is-defeated"}${player.id === me.id ? " is-me" : ""}`}>
      <Emblem seat={player.id} personality={computer ? player.personality : undefined} />
      <div class="sod-neighbour-name">
        <h3>{place !== undefined && <b class="sod-number">{text.number(place)}. </b>}{nameOf(player)}</h3><p class="sod-second">{titleOf(player) ?? text.t("diplomacy.human")}</p>
        {(place === undefined || !player.alive) && <p class={`sod-relation ${player.alive ? relation.tone : ""}`}><Icon name={player.alive ? relation.icon : "casualties"} />{text.t(!player.alive ? "diplomacy.defeated" : ally ? "diplomacy.team" : relation.key)}</p>}
        {place === undefined && !ally && player.memory !== 0 && <Feeling word={player.memory} />}
      </div>
      {!isNomad(player) && <div class="sod-neighbour-figures">{place !== undefined && <div class="sod-stat"><b class="sod-number">{text.number(player.conquests)}</b><span>{text.t("standing.conquests")}</span></div>}<div class="sod-stat"><b class="sod-number">{text.number(player.score)}</b><span>{text.t("diplomacy.score")}</span></div></div>}
      {player.alive && !ally && !isNomad(player) && !model.spectating && place === undefined && (
        <div class="sod-neighbour-actions">
          {offer && player.offer === Diplomacy.begMercy && <div class="sod-offer is-plea"><strong>{text.t(offer)}</strong><PleaAnswer player={player} /></div>}
          {offer && player.offer !== Diplomacy.begMercy && <div class="sod-offer"><span>{text.t(offer)}</span><Button size="small" variant="primary" onClick={say(Diplomacy.accept)}>{text.t("diplomacy.accept")}</Button><Button size="small" onClick={say(Diplomacy.reject)}>{text.t("diplomacy.reject")}</Button></div>}
          {player.mayBeg && <Button size="small" hint={text.t("diplomacy.beg.info")} onClick={say(Diplomacy.begMercy)}>{text.t("diplomacy.beg")}</Button>}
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

function Neighbours({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, localization: text } = useHud();
  const [gift, setGift] = useState<number>(100);
  // Nobody makes friends under the reckoning. What counts there is who stands where.
  if (model.reckoning !== undefined) {
    return (
      <>
        <p>{text.t("reckoning.info", TERMS.reckoning)}</p>
        <ol class="sod-neighbours is-ranking">{model.standings().map(({ player, place }) => <Neighbour key={player.id} player={player} me={me} gift={gift} place={place} />)}</ol>
      </>
    );
  }
  const others = model.players().filter((player) => player.id !== me.id || model.spectating);
  return (
    <Reserved command={Command.diplomacy}>
      {!model.spectating && others.length > 0 && <Segmented label={text.t("diplomacy.gift")} value={gift} options={GIFTS.map((value) => ({ value, label: text.number(value) }))} onChange={setGift} />}
      {others.length ? <ul class="sod-neighbours">{others.map((player) => <Neighbour key={player.id} player={player} me={me} gift={gift} />)}</ul> : <p class="sod-empty">{text.t("diplomacy.alone")}</p>}
    </Reserved>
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

function Research({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, localization: text } = useHud();
  return (
    <div class="sod-columns is-wide">
      {(["school", "military_academy"] as const).map((place) => {
        const kind = BUILDINGS.findIndex((def) => def.key === place);
        const built = model.buildings((k, owner) => k === kind && owner === me.id).some((building) => building.progress >= FULL);
        return <section key={place}><h3><Icon name={`building.${place}`} />{text.building(kind)}{!built && <small>{text.t("research.notBuilt")}</small>}</h3><Reserved command={Command.research} kind={kind}><ul class="sod-technologies">{TECHNOLOGIES.map((def, id) => def.at === place && <Technology key={def.key} def={def} id={id} me={me} hasPlace={built} />)}</ul></Reserved></section>;
      })}
    </div>
  );
}

export const CLAIM_ICONS = { land: "building.watchtower", riches: "good.gold" } as const;

/** The mission's goals, or one line per living enemy in a skirmish. */
export function useObjectives(): readonly Objective[] {
  const { model, objectives, localization: text, nameOf } = useHud();
  const me = useMe();
  if (objectives) return objectives.value;
  return model.players().filter((player) => me && player.team !== me.team).map((player) => ({ id: String(player.id), text: isNomad(player) ? text.t("objective.raids", { n: player.score, limit: RAIDS.waves }) : text.t("objective.defeat", { name: nameOf(player) }), done: !player.alive }));
}
function Goals(): JSX.Element {
  const { model, localization: text, nameOf } = useHud();
  const goals = useObjectives(), claims = model.claims();
  if (!goals.length && !claims.length) return <p class="sod-empty">{text.t("objective.none")}</p>;
  const list = <ul class="sod-goals">{goals.map((goal) => <li key={goal.id} class={goal.failed ? "is-failed" : goal.done ? "is-done" : ""}><span class="sod-checkbox-box"><Icon name={goal.failed ? "cross" : goal.done ? "check" : "objectives"} /></span><span>{goal.text}{goal.optional && <small>{text.t("objective.optional")}</small>}</span></li>)}</ul>;
  if (!claims.length) return list;
  return (
    <>
      {list}
      <h3>{text.t("claim.ways")}</h3>
      <ul class="sod-goals">
        {claims.map(({ way, needed, held, team, seconds }) => {
          const holder = model.players().find((player) => player.alive && player.team === team);
          return <li key={way}><span class="sod-checkbox-box"><Icon name={CLAIM_ICONS[way]} /></span><span>{text.t(`claim.${way}`, { needed, count: TERMS[way].count })}<small>{holder ? text.t("claim.soon", { name: nameOf(holder), time: text.duration(seconds!) }) : text.t("resource.of", { have: held, limit: needed })}</small></span></li>;
        })}
      </ul>
    </>
  );
}

const SECTIONS: readonly { id: PanelName; label: MessageKey; icon: IconName }[] = [
  { id: "build", label: "panel.build", icon: "building.keep" }, { id: "military", label: "panel.military", icon: "army" }, { id: "economy", label: "panel.goods", icon: "storage" }, { id: "people", label: "panel.people", icon: "population" },
  { id: "trade", label: "panel.trade", icon: "trade" }, { id: "diplomacy", label: "panel.diplomacy", icon: "diplomacy" }, { id: "research", label: "panel.research", icon: "research" }, { id: "objectives", label: "panel.objectives", icon: "objectives" },
];
const CONTENT: Record<PanelName, (props: { me: PlayerInfo }) => JSX.Element> = { build: Build, military: Army, economy: Goods, people: People, trade: Trade, diplomacy: Neighbours, research: Research, objectives: Goals };
const TAX_WORDS = ["lord.tax.0", "lord.tax.1", "lord.tax.2", "lord.tax.3", "lord.tax.4"] as const;

/**
 * The bag: everything a ruler manages, over the whole screen, so that the world is free of panels while it is closed.
 * What the realm has stands on one side, its ruler and army on the other, and what can be chosen in between.
 */
export function Bag(): JSX.Element | null {
  const { model, panel, settings, localization: text, nameOf } = useHud();
  const me = useMe();
  const box = useRef<HTMLDivElement>(null);
  const open = panel.value;
  useEffect(() => { if (open) box.current?.focus({ preventScroll: true }); }, [open === undefined]);
  if (!open || !me) return null;
  const Content = CONTENT[open];
  const tabs = SECTIONS.filter(({ id }) => !model.spectating || (id !== "build" && id !== "trade")).map(({ id, label, icon }) => (id === "diplomacy" && model.reckoning !== undefined ? { id, label: text.t("panel.standings"), icon: "trophy" as const } : { id, label: text.t(label), icon }));
  return (
    <div ref={box} class="sod-bag" role="dialog" aria-label={text.t("action.inventory")} tabIndex={-1} onKeyDown={(event) => {
      // The bag itself has the focus after it opens, so that its key also closes it. The arrows lead inside.
      if (event.target !== box.current || !event.key.startsWith("Arrow")) return;
      event.preventDefault();
      box.current!.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.focus();
    }}>
      <Tabs label={text.t("action.inventory")} tabs={tabs} value={open} onChange={(next) => { panel.value = next; }}><ScrollArea key={open} label={text.t("action.inventory")}><Content me={me} /></ScrollArea></Tabs>
      <div class="sod-bag-tools"><Speed /><IconButton icon="cross" label={text.t("close")} keys={chordLabel(settings.signal.value.bindings.inventory[0])} showKeys onClick={() => { panel.value = undefined; }} /></div>
      <section class="sod-bag-stores"><ScrollArea><Watching /><h3>{text.t("resource.stock")}</h3><Stores me={me} /></ScrollArea></section>
      <section class="sod-bag-ruler"><ScrollArea>
        <div class="sod-lord-portrait"><Portrait ruler={me.controller === Controller.computer ? PERSONALITIES[me.personality]! : "player"} /></div>
        <h3>{nameOf(me)}</h3><p class="sod-second">{text.t("lord.status", { count: me.army, tax: text.t(TAX_WORDS[me.tax] ?? TAX_WORDS[2]) })}</p>
        <ArmyList me={me} />
      </ScrollArea></section>
    </div>
  );
}
