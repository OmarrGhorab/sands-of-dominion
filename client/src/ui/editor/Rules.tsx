import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Goal, MapRules } from "../../game/edit";
import { BUILDINGS, GOODS } from "../../generated/data";
import { OBJECTIVES } from "../../generated/interface";
import { Button, Dialog, IconButton, Select, Slider, TextField, Toggle } from "../components";
import { useText } from "../context";
import { goalText } from "./goals";

type Kind = Goal["kind"];
const AMOUNT: Record<Kind, { least: number; most: number; step: number; usual: number }> = {
  defeat_rivals: { least: 0, most: 0, step: 1, usual: 0 }, stock_good: { least: 50, most: 5000, step: 50, usual: 200 }, reach_population: { least: 10, most: 300, step: 5, usual: 50 },
  survive_until_day: { least: 2, most: 60, step: 1, usual: 12 }, reach_happiness: { least: 30, most: 95, step: 5, usual: 70 }, own_buildings: { least: 1, most: 40, step: 1, usual: 1 },
};
/** The engine holds 16, but nobody reads that many. */
const MOST_GOALS = 8;

interface RulesProps { name: string; rules: MapRules; rivals: readonly { id: number; name: string }[]; onChange: (name: string, rules: MapRules) => void; onClose: () => void }

/** Name, story and goals of a map. */
export function RulesDialog({ name, rules, rivals, onChange, onClose }: RulesProps): JSX.Element {
  const text = useText();
  const [goal, setGoal] = useState<Goal>({ kind: "stock_good", what: 0, amount: AMOUNT.stock_good.usual });
  const set = (patch: Partial<MapRules>): void => onChange(name, { ...rules, ...patch });
  const range = AMOUNT[goal.kind];
  const things = goal.kind === "stock_good" ? GOODS.map((_, id) => ({ value: id, label: text.good(id) })) : goal.kind === "own_buildings" ? BUILDINGS.flatMap((def, id) => (def.role === "keep" || def.needs ? [] : [{ value: id, label: text.building(id) }])) : undefined;
  return (
    <Dialog size="large" icon="objectives" title={text.t("editor.rules")} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{text.t("editor.done")}</Button>}>
      <div class="sod-columns is-wide">
        <section class="sod-rules">
          <TextField label={text.t("editor.name")} value={name} maxLength={40} autoFocus onInput={(next) => onChange(next, rules)} />
          <TextField label={text.t("editor.description")} value={rules.description} maxLength={200} onInput={(description) => set({ description })} />
          {rivals.map(({ id, name: rival }) => <Toggle key={id} label={text.t("editor.peace", { name: rival })} checked={rules.peace.includes(id)} onChange={(on) => set({ peace: on ? [...rules.peace, id] : rules.peace.filter((one) => one !== id) })} />)}
        </section>
        <section class="sod-rules">
          <h3>{text.t("panel.objectives")}</h3>
          {!rules.goals.length && <p class="sod-second">{text.t("editor.noGoals")}</p>}
          <ul class="sod-goals">{rules.goals.map((one, i) => <li key={i}><span>{goalText(text, one)}</span><IconButton size="small" icon="cross" label={text.t("editor.removeGoal")} onClick={() => set({ goals: rules.goals.filter((_, j) => j !== i) })} /></li>)}</ul>
          <Select label={text.t("editor.goalKind")} value={goal.kind} options={OBJECTIVES.map((kind) => ({ value: kind, label: text.t(`goal.kind.${kind}`) }))} onChange={(kind) => setGoal({ kind, what: kind === "own_buildings" ? BUILDINGS.findIndex((def) => def.key === "house") : 0, amount: AMOUNT[kind].usual })} />
          {things && <Select label={text.t(goal.kind === "stock_good" ? "editor.good" : "editor.building")} value={goal.what} options={things} onChange={(what) => setGoal({ ...goal, what })} />}
          {range.most > 0 && <Slider label={text.t("editor.amount")} min={range.least} max={range.most} step={range.step} value={goal.amount} format={text.number} onChange={(amount) => setGoal({ ...goal, amount })} />}
          <Button icon="plus" disabled={rules.goals.length >= MOST_GOALS} onClick={() => set({ goals: [...rules.goals, goal] })}>{text.t("editor.addGoal")}</Button>
        </section>
      </div>
    </Dialog>
  );
}
