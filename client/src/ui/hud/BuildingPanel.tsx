import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { BUILDINGS, GOODS, UNITS, type BuildingDef, type UnitKey } from "../../generated/data";
import { BuildingFlag, Command, InspectRecord } from "../../generated/interface";
import { trainsIn } from "../../game/mechanics";
import { tunnelOf } from "../../game/tunnels";
import { FULL, has, type BuildingInfo, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import type { MessageKey } from "../../localization";
import { Button, CostLine, CostList, Dialog, Icon, IconButton, missing, OrderArt, ProgressBar, ScrollArea, Segmented, Tooltip, UnitArt } from "../components";
import { buildingIcon, goodIcon } from "../icons";
import { Theirs } from "./Offices";
import { Row } from "./Stores";
import { useHud, useMe } from "./context";
import { RationControl, TaxControl } from "./Economy";

/** What keeps a building from working, worst first. */
export function troubleOf(building: BuildingInfo): MessageKey | undefined {
  const { flags } = building;
  if (building.fire) return "building.burning";
  if (has(flags, BuildingFlag.paused)) return "building.paused";
  if (has(flags, BuildingFlag.noResource)) return "building.noResource";
  if (has(flags, BuildingFlag.noWorkers)) return "building.noWorkers";
  if (has(flags, BuildingFlag.noInput)) return "building.noInput";
  if (has(flags, BuildingFlag.storageFull)) return "building.storageFull";
  return undefined;
}
/** Only defensive works have a stronger second level. */
const upgradable = (def: BuildingDef): boolean => def.role === "tower" || def.role === "gate";
const DOORS: Partial<Record<BuildingDef["role"], { panel: "trade" | "diplomacy" | "research" | "military"; label: MessageKey }>> = {
  market: { panel: "trade", label: "panel.trade" }, trade: { panel: "trade", label: "panel.trade" }, embassy: { panel: "diplomacy", label: "panel.diplomacy" },
  school: { panel: "research", label: "panel.research" }, academy: { panel: "research", label: "panel.research" }, training: { panel: "military", label: "panel.military" },
};

function useInspect(building: number): Int32Array | undefined {
  const { link, model } = useHud();
  const frame = model.frame.value;
  const [record, setRecord] = useState<Int32Array>();
  useEffect(() => {
    let current = true;
    void link.inspect(building).then((next) => { if (current) setRecord(next); });
    return () => { current = false; };
  }, [link, building, frame]);
  return record && InspectRecord.id(record, 0) === building ? record : undefined;
}

/** `buildings` are all that could train the soldier. The one with the least to do gets the order. */
function RecruitCard({ unit, buildings, me }: { unit: UnitKey; buildings: readonly number[]; me: PlayerInfo }): JSX.Element {
  const { link, localization: text, orders, audio } = useHud();
  const kind = UNITS.findIndex((def) => def.key === unit);
  const def = UNITS[kind]!;
  const locked = !buildings.length || missing(def.cost, me.goods).length > 0;
  const train = async (count: number): Promise<void> => {
    const queues = await Promise.all(buildings.map(async (id) => { const record = await link.inspect(id); return { id, length: record ? InspectRecord.queueLength(record, 0) : Infinity }; }));
    const free = queues.reduce((best, one) => (one.length < best.length ? one : best));
    void orders.send(commands.recruit(free.id, kind, count));
  };
  return (
    <Tooltip content={() => (
      <><h3>{text.unit(kind)}</h3><p>{text.unitInfo(kind)}</p><CostList cost={def.cost} stock={me.goods} />
        <Row label={text.t("unit.health")} value={text.number(def.hp)} /><Row label={text.t("unit.damage")} value={text.number(def.damage)} /><Row label={text.t("unit.range")} value={text.number(def.range)} />
        <Row label={text.t("unit.upkeep")} value={text.number(def.upkeep)} /><Row label={text.t("unit.training")} value={text.t("seconds", { count: def.train })} /><p class="sod-second">{text.t("recruit.help")}</p></>
    )}>
      <button type="button" class={`sod-card is-recruit${locked ? " is-locked" : ""}`} aria-disabled={locked || undefined}
        onClick={(event) => { if (locked) { audio.play("denied"); return; } audio.play("click"); void train(event.shiftKey ? 5 : 1); }}>
        <UnitArt kind={kind} /><strong>{text.unit(kind)}</strong><CostLine cost={def.cost} stock={me.goods} limit={3} />
      </button>
    </Tooltip>
  );
}

function Queue({ record, building }: { record: Int32Array; building: number }): JSX.Element | null {
  const { model, localization: text, orders } = useHud();
  const length = InspectRecord.queueLength(record, 0);
  if (!length) return null;
  const kind = InspectRecord.queueKind(record, 0);
  return (
    <div class="sod-queue">
      <span class="sod-queue-icon">{UNITS[kind] && <UnitArt kind={kind} />}<span class="sod-badge">{text.number(length)}</span></span>
      <div><span>{text.t("recruit.training", { name: UNITS[kind] ? text.unit(kind) : "" })}</span><ProgressBar thin tone="action" label={text.t("recruit.progress")} value={InspectRecord.queueProgress(record, 0)} max={FULL} /></div>
      {model.may(Command.cancelRecruit) && <IconButton size="small" icon="cross" label={text.t("recruit.cancel")} onClick={() => void orders.send(commands.cancelRecruit(building))} />}
    </div>
  );
}

function Training({ building }: { building: number }): JSX.Element | null {
  const record = useInspect(building);
  return record ? <Queue record={record} building={building} /> : null;
}
/** One kind of training ground: whom it trains, and who is being trained in all of them. */
export function Recruits({ kind, me }: { kind: number; me: PlayerInfo }): JSX.Element {
  const { model, localization: text } = useHud();
  const ready = model.buildings((k, owner) => k === kind && owner === me.id).filter((building) => building.progress >= FULL).map(({ id }) => id);
  return (
    <section class="sod-recruits">
      <h3><Icon name={buildingIcon(kind)} />{text.building(kind)}{!ready.length && <small>{text.t("research.notBuilt")}</small>}</h3>
      <div class="sod-items">{trainsIn(BUILDINGS[kind]!, (key) => model.plays(key)).map((unit) => <RecruitCard key={unit} unit={unit} buildings={ready} me={me} />)}</div>
      {ready.map((id) => <Training key={id} building={id} />)}
    </section>
  );
}

function Production({ def, building, record }: { def: BuildingDef; building: BuildingInfo; record: Int32Array | undefined }): JSX.Element {
  const { model, localization: text, orders } = useHud();
  const makes = Array.isArray(def.makes) ? def.makes : def.makes ? [def.makes] : [];
  const idOf = (key: string): number => GOODS.findIndex((good) => good.key === key);
  const stocks = record ? [...InspectRecord.stock(record, 0)].flatMap((amount, good) => (amount ? [[good, amount] as const] : [])) : building.stock ? [[building.good, building.stock] as const] : [];
  return (
    <div class="sod-production">
      {makes.length > 1 && record && model.may(Command.setProduct, building.kind) && <Segmented hideLabel label={text.t("building.product")} value={InspectRecord.product(record, 0)} options={makes.map((key) => ({ value: idOf(key), label: text.good(idOf(key)), art: <Icon name={`good.${key}`} /> }))} onChange={(good) => void orders.send(commands.setProduct(building.id, good))} />}
      {makes.length > 0 && <div class="sod-meter"><Icon name={`good.${makes.length > 1 && record ? GOODS[InspectRecord.product(record, 0)]?.key ?? makes[0]! : makes[0]!}`} /><span>{text.t("building.work")}</span><b class="sod-number">{text.percent(Math.round((building.work / FULL) * 100))}</b><ProgressBar thin tone="action" label={text.t("building.work")} value={building.work} max={FULL} /></div>}
      {stocks.length > 0 && <ul class="sod-stock" aria-label={text.t("building.stock")}>{stocks.map(([good, amount]) => <li key={good}><Icon name={goodIcon(good)} /><b class="sod-number">{text.number(amount)}</b><span>{text.good(good)}</span></li>)}</ul>}
    </div>
  );
}

export function BuildingPanel({ id }: { id: number }): JSX.Element | null {
  const { model, renderer, input, orders, panel, localization: text } = useHud();
  const me = useMe();
  const record = useInspect(id);
  const [rallyX, rallyY] = record ? [InspectRecord.rallyX(record, 0), InspectRecord.rallyY(record, 0)] : [-1, -1];
  useEffect(() => {
    renderer.setRally(rallyX < 0 ? undefined : { x: rallyX, y: rallyY });
    return () => renderer.setRally(undefined);
  }, [renderer, rallyX, rallyY]);
  const [confirming, setConfirming] = useState(false);
  const building = model.building(id);
  if (!building) return null;
  const def = BUILDINGS[building.kind]!;
  const own = building.owner === model.viewer;
  const done = building.progress >= FULL;
  const trouble = own && done ? troubleOf(building) : undefined;
  const health = building.hp / FULL;
  const workers = record ? InspectRecord.maxWorkers(record, 0) : def.workers ?? 0;
  const paused = has(building.flags, BuildingFlag.paused);
  const open = has(building.flags, BuildingFlag.gateOpen);
  const garrison = record ? InspectRecord.garrison(record, 0) : 0;
  const door = DOORS[def.role];
  const tunnel = tunnelOf(building);
  const may = (command: number): boolean => model.may(command, building.kind);
  const rule = def.role === "keep" || def.role === "treasury";
  return (
    <div class="sod-selection">
      <div class="sod-details">
        <span class="sod-details-icon"><Icon name={buildingIcon(building.kind)} /></span>
        <div class="sod-details-head">
          <h3>{text.building(building.kind)}</h3>
          <p class={trouble ? "is-bad" : "sod-second"}>{trouble && <Icon name="warning" />}{text.t(!done ? "building.constructing" : tunnel ? (tunnel.ready ? "tunnel.ready" : "tunnel.digging") : trouble ?? (has(building.flags, BuildingFlag.upgraded) ? "building.upgraded" : "building.fine"))}</p>
        </div>
        <div class={`sod-meters${def.trains ? " is-packed" : ""}`}>
          {done && tunnel && <div class="sod-meter"><Icon name="jobs" /><span>{text.t("tunnel.dug")}</span><b class="sod-number">{text.percent(Math.round(tunnel.dug * 100))}</b><ProgressBar thin tone="action" label={text.t("tunnel.dug")} value={tunnel.dug} max={1} /></div>}
          {done ? def.hp > 0 && <div class="sod-meter"><Icon name="heart" /><span>{text.t("building.strength")}</span><b class="sod-number">{text.percent(Math.round(health * 100))}</b><ProgressBar thin label={text.t("building.strength")} value={health} max={1} /></div>
            : <div class="sod-meter"><Icon name="jobs" /><span>{text.t("building.progress")}</span><b class="sod-number">{text.percent(Math.round((building.progress / FULL) * 100))}</b><ProgressBar thin tone="action" label={text.t("building.progress")} value={building.progress} max={FULL} /></div>}
          {own && workers > 0 && <div class="sod-meter is-flat"><Icon name="worker" /><span>{text.t("fact.workers")}</span><b class="sod-number">{text.t("resource.of", { have: building.workers, limit: workers })}</b></div>}
          {garrison > 0 && <div class="sod-meter is-flat"><Icon name="army" /><span>{text.t("building.garrison")}</span><b class="sod-number">{text.number(garrison)}</b></div>}
          {own && done && def.trains && record && <Queue record={record} building={id} />}
        </div>
      </div>
      {own && done && me && (
        <>
          <div class="sod-building-main">
            <Theirs command={def.trains ? Command.recruit : rule ? Command.setTax : Command.demolish} kind={building.kind} />
            {def.trains && may(Command.recruit) && <ScrollArea horizontal class="sod-cards">{trainsIn(def, (key) => model.plays(key)).map((unit) => <RecruitCard key={unit} unit={unit} buildings={[id]} me={me} />)}</ScrollArea>}
            {!def.trains && rule && may(Command.setTax) && <div class="sod-rule"><TaxControl level={me.tax} /><RationControl level={me.ration} /></div>}
            {!def.trains && !rule && !tunnel && <Production def={def} building={building} record={record} />}
            {!def.trains && !def.makes && !def.stores && !rule && <p class="sod-building-info">{text.buildingInfo(building.kind)}</p>}
          </div>
          <div class="sod-commands">
            <div class="sod-command-grid" role="group" aria-label={text.t("units.orders")}>
              {door && <IconButton icon={<OrderArt order={door.panel} />} label={text.t(door.label)} onClick={() => { panel.value = door.panel; }} />}
              {tunnel?.ready && may(Command.collapse) && <IconButton icon={<OrderArt order="collapse" />} label={text.t("tunnel.collapse")} info={text.t("tunnel.collapse.info")} onClick={() => void orders.send(commands.collapse(id))} />}
              {def.role === "pitch" && !building.fire && may(Command.light) && <IconButton icon={<OrderArt order="light" />} label={text.t("building.light")} info={text.t("building.light.info")} onClick={() => void orders.send(commands.light(id))} />}
              {(def.role === "gate" || def.role === "postern") && may(Command.toggleGate) && <IconButton icon={<OrderArt order={open ? "closeGate" : "openGate"} />} label={text.t(open ? "building.closeGate" : "building.openGate")} onClick={() => void orders.send(commands.toggleGate(id))} />}
              {def.role === "oil" && may(Command.pourOil) && <IconButton icon={<OrderArt order="pourOil" />} label={text.t("building.pourOil")} info={text.t("building.pourOil.info")} onClick={() => void orders.send(commands.pourOil(id))} />}
              {def.workers && def.makes && may(Command.setPaused) && <IconButton icon={<OrderArt order={paused ? "resumeWork" : "pauseWork"} />} label={text.t(paused ? "building.resume" : "building.pause")} info={text.t("building.pause.info")} toggle active={paused} onClick={() => void orders.send(commands.setPaused(id, !paused))} />}
              {def.trains && may(Command.setRally) && <IconButton icon={<OrderArt order="rally" />} label={text.t("building.rally")} info={text.t("building.rally.info")} toggle active={input.target.value?.order === "rally"} onClick={() => input.aim({ order: "rally", building: id })} />}
              {upgradable(def) && may(Command.upgrade) && !has(building.flags, BuildingFlag.upgraded) && <IconButton icon={<OrderArt order="upgrade" />} label={text.t("building.upgrade")} info={text.t("building.upgrade.info")} onClick={() => void orders.send(commands.upgrade(id))} />}
              {def.hp > 0 && building.hp < FULL && may(Command.repair) && <IconButton icon={<OrderArt order="repair" />} label={text.t("building.repair")} info={text.t("building.repair.info")} onClick={() => void orders.send(commands.repair(id))} />}
              {def.role !== "keep" && may(Command.demolish) && <IconButton icon={<OrderArt order="demolish" />} danger label={text.t("building.demolish")} info={text.t("building.demolish.info")} onClick={() => setConfirming(true)} />}
            </div>
          </div>
        </>
      )}
      {confirming && (
        <Dialog size="small" icon="demolish" title={text.t("building.demolish.title", { name: text.building(building.kind) })} onClose={() => setConfirming(false)} footer={<><Button onClick={() => setConfirming(false)} autoFocus>{text.t("cancel")}</Button><Button variant="danger" icon="warning" onClick={() => { setConfirming(false); void orders.send(commands.demolish(id)); }}>{text.t("building.demolish")}</Button></>}>
          <p>{text.t("building.demolish.info")}</p>
        </Dialog>
      )}
    </div>
  );
}
