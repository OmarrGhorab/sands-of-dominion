import type { JSX } from "preact";
import { BUILDINGS, type BuildingDef } from "../../generated/data";
import type { PlayerInfo } from "../../input/model";
import { CostLine, CostList, Icon, missing, Tabs, Tooltip } from "../components";
import type { IconName } from "../icons";
import { Row } from "./Stores";
import { useHud } from "./context";

export const CATEGORIES = ["castle", "industry", "farming", "town", "military", "siege"] as const;
export type BuildCategory = (typeof CATEGORIES)[number];
export const categoryIcon = (category: BuildCategory): IconName => `category.${category}`;

/** The keep is placed by the map, so it is never offered. */
const offered = (category: BuildCategory): number[] => BUILDINGS.flatMap((def, kind) => (def.category === category && def.role !== "keep" ? [kind] : []));

export function BuildingFacts({ def }: { def: BuildingDef }): JSX.Element {
  const { localization: text } = useHud();
  const facts: [string, string][] = [[text.t("fact.size"), `\u2066${def.size[0]} × ${def.size[1]}\u2069`]];
  if (def.workers) facts.push([text.t("fact.workers"), text.number(def.workers)]);
  if (def.housing) facts.push([text.t("fact.housing"), text.number(def.housing)]);
  if (def.capacity) facts.push([text.t("fact.capacity"), text.number(def.capacity)]);
  if (def.happiness) facts.push([text.t("people.happiness"), text.signed(def.happiness)]);
  if (def.limit) facts.push([text.t("fact.limit"), text.number(def.limit)]);
  return <>{facts.map(([label, value]) => <Row key={label} label={label} value={value} />)}</>;
}

function Card({ kind, me, full }: { kind: number; me: PlayerInfo; full: boolean }): JSX.Element {
  const { localization: text, placement, panel, audio } = useHud();
  const def = BUILDINGS[kind]!;
  const locked = full || missing(def.cost, me.goods).length > 0;
  const choose = (): void => {
    if (locked) { audio.play("denied"); return; }
    audio.play("click");
    // Out of the bag and into the hand: the world has to be in sight again.
    panel.value = undefined;
    placement.begin(kind);
  };
  return (
    <Tooltip content={() => <><h3>{text.building(kind)}</h3><p>{text.buildingInfo(kind)}</p><CostList cost={def.cost} stock={me.goods} /><BuildingFacts def={def} />{full && <p class="is-bad">{text.t("reject.limit")}</p>}</>}>
      <button type="button" class={`sod-card${locked ? " is-locked" : ""}`} aria-disabled={locked || undefined} onClick={choose}>
        <Icon name={`building.${def.key}`} /><strong>{text.building(kind)}</strong>
        {full ? <span class="sod-cost is-missing"><Icon name="lock" />{text.t("build.limit")}</span> : <CostLine cost={def.cost} stock={me.goods} />}
      </button>
    </Tooltip>
  );
}

export function Build({ me }: { me: PlayerInfo }): JSX.Element {
  const { model, buildCategory, localization: text } = useHud();
  const built = new Map<number, number>();
  for (const { kind } of model.buildings((_, owner) => owner === me.id)) built.set(kind, (built.get(kind) ?? 0) + 1);
  return (
    <Tabs label={text.t("build.label")} tabs={CATEGORIES.map((category) => ({ id: category, label: text.t(`category.${category}`), icon: categoryIcon(category) }))} value={buildCategory.value} onChange={(category) => { buildCategory.value = category; }}>
      <div class="sod-items">{offered(buildCategory.value).map((kind) => <Card key={kind} kind={kind} me={me} full={(built.get(kind) ?? 0) >= (BUILDINGS[kind]!.limit ?? Infinity)} />)}</div>
    </Tabs>
  );
}
