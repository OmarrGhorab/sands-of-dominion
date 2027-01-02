import type { JSX } from "preact";
import { UNITS } from "../../generated/data";
import { Command, Formation } from "../../generated/interface";
import { chordLabel, type Action } from "../../input/bindings";
import { FULL, hasTorch, isHolding, type UnitInfo } from "../../input/model";
import type { MessageKey } from "../../localization";
import { Icon, IconButton, OrderArt, Portrait, ProgressBar, ScrollArea, toneOf, Tooltip, UnitArt } from "../components";
import type { IconName } from "../icons";
import { Theirs } from "./Offices";
import { faceOf } from "./Ruler";
import { Row } from "./Stores";
import { useHud } from "./context";

const FORMATIONS: readonly (keyof typeof Formation)[] = ["line", "column", "square", "wedge", "shieldWall", "loose", "defensive"];
const ORDERS = ["attackMove", "patrol", "guard", "hold", "stop", "regroup", "retreat", "torches"] as const satisfies readonly Action[];
const average = (units: readonly UnitInfo[], of: (unit: UnitInfo) => number): number => units.reduce((sum, unit) => sum + of(unit), 0) / units.length;

/** Selected units of one kind: click keeps only them, Shift-click removes them. */
function UnitCard({ kind, units }: { kind: number; units: readonly UnitInfo[] }): JSX.Element {
  const { model, localization: text, audio } = useHud();
  const health = average(units, (unit) => unit.hp) / FULL;
  return (
    <Tooltip content={() => <><h3>{text.unit(kind)}</h3><p>{text.unitInfo(kind)}</p><p class="sod-second">{text.t("units.card.help")}</p></>}>
      <button type="button" class="sod-unit-card" aria-label={text.t("units.card", { name: text.unit(kind), count: units.length, health: Math.round(health * 100) })}
        onClick={(event) => {
          audio.play("select");
          const ids = new Set(units.map((unit) => unit.id));
          model.select(event.shiftKey ? [...model.selection.peek().units].filter((id) => !ids.has(id)) : ids);
        }}>
        <UnitArt kind={kind} /><ProgressBar thin label={text.t("unit.health")} value={health} max={1} /><b class="sod-number">{text.number(units.length)}</b>
      </button>
    </Tooltip>
  );
}

function UnitDetails({ unit }: { unit: UnitInfo }): JSX.Element {
  const { model, localization: text, nameOf } = useHud();
  const def = UNITS[unit.kind]!;
  // A ruler goes by name and face.
  const person = def.key === "ruler" || def.key === "captive" ? model.players().find(({ id }) => id === unit.owner) : undefined;
  const meters: [MessageKey, IconName, number][] = [["unit.health", "heart", unit.hp], ["unit.morale", "morale", unit.morale], ["unit.stamina", "stamina", unit.stamina]];
  return (
    <div class="sod-details is-unit">
      <span class="sod-details-icon">{person ? <Portrait ruler={faceOf(person)} /> : <UnitArt kind={unit.kind} />}</span>
      <div class="sod-details-head"><h3>{person ? nameOf(person) : text.unit(unit.kind)}</h3><p class="sod-second">{text.t("unit.level", { level: unit.level + 1 })}</p></div>
      <div class="sod-meters">
        {meters.map(([label, icon, value]) => <div key={label} class="sod-meter"><Icon name={icon} /><span>{text.t(label)}</span><b class="sod-number">{text.number(Math.round((value / FULL) * 100))}</b><ProgressBar thin label={text.t(label)} value={value} max={FULL} tone={toneOf(value / FULL)} /></div>)}
      </div>
      <div class="sod-facts">
        <Row label={text.t("unit.damage")} value={text.number(def.damage)} /><Row label={text.t("unit.armor")} value={text.number(def.armor)} />
        <Row label={text.t("unit.range")} value={text.number(def.range)} /><Row label={text.t("unit.speed")} value={text.number(def.speed)} />
      </div>
    </div>
  );
}

export function UnitPanel(): JSX.Element | null {
  const { model, input, settings, localization: text } = useHud();
  void model.frame.value;
  const units = model.selectedUnits();
  if (!units.length) return null;
  const own = units.every((unit) => unit.owner === model.viewer && UNITS[unit.kind]!.key !== "captive");
  const kinds = Map.groupBy(units, (unit) => unit.kind);
  const { bindings } = settings.signal.value;
  const aimed = input.target.value?.order;
  return (
    <div class="sod-selection">
      {units.length === 1 ? <UnitDetails unit={units[0]!} /> : <ScrollArea horizontal class="sod-unit-cards">{[...kinds].sort(([a], [b]) => a - b).map(([kind, list]) => <UnitCard key={kind} kind={kind} units={list} />)}</ScrollArea>}
      {own && <Theirs command={Command.move} />}
      {own && model.may(Command.move) && (
        <div class="sod-commands">
          <div class="sod-command-row" role="group" aria-label={text.t("units.orders")}>
            {ORDERS.filter((action) => action !== "torches" || model.nightTurn !== undefined).map((action) => <IconButton key={action} icon={<OrderArt order={action === "regroup" ? "rally" : action} />} label={text.t(`action.${action}`)} info={text.t(`order.${action}.info`)} keys={chordLabel(bindings[action][0])} showKeys onClick={() => input.run(action)}
              toggle={action !== "stop" && action !== "regroup" && action !== "retreat"} active={aimed === action || (action === "hold" && units.every(isHolding)) || (action === "torches" && units.every(hasTorch))} />)}
          </div>
          <div class="sod-command-row" role="group" aria-label={text.t("units.formation")}>
            {FORMATIONS.map((name) => <IconButton key={name} size="small" icon={<OrderArt order={name} />} label={text.t(`formation.${name}`)} info={text.t(`formation.${name}.info`)} toggle active={input.formation.value === Formation[name]} onClick={() => input.setFormation(Formation[name])} />)}
          </div>
        </div>
      )}
    </div>
  );
}
