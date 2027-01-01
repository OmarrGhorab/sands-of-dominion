import type { JSX } from "preact";
import { GOODS, type Cost } from "../../generated/data";
import { useText } from "../context";
import { goodIcon } from "../icons";
import { Icon } from "./Icon";

/** A cost as `[good id, amount]` pairs, in the order of the goods table. */
export const costOf = (cost: Cost): [number, number][] => GOODS.flatMap((good, id) => (cost[good.key] ? [[id, cost[good.key]!]] : []));
export const missing = (cost: Cost, stock: readonly number[]): [number, number][] => costOf(cost).filter(([good, amount]) => (stock[good] ?? 0) < amount);

/** Each requirement on its own line with a check mark, as in the approved tooltip. */
export function CostList({ cost, stock }: { cost: Cost; stock: readonly number[] }): JSX.Element {
  const text = useText();
  return (
    <ul class="sod-cost-list">
      {costOf(cost).map(([good, amount]) => {
        const have = Math.max(0, Math.floor(stock[good] ?? 0));
        const enough = have >= amount;
        return <li key={good} class={enough ? "is-met" : "is-missing"}><Icon name={enough ? "check" : "missing"} /><span>{text.good(good)} {text.number(amount)}{!enough && ` ${text.t("cost.have", { have })}`}</span></li>;
      })}
    </ul>
  );
}

/** One line for a card: the first missing good when something is missing, otherwise up to `limit` goods. */
export function CostLine({ cost, stock, limit = 2 }: { cost: Cost; stock: readonly number[]; limit?: number }): JSX.Element {
  const text = useText();
  const lacking = missing(cost, stock)[0];
  if (lacking) return <span class="sod-cost is-missing"><Icon name="lock" />{text.good(lacking[0])} {text.number(lacking[1])}</span>;
  return <span class="sod-cost">{costOf(cost).slice(0, limit).map(([good, amount]) => <span key={good}><Icon name={goodIcon(good)} />{text.number(amount)}</span>)}</span>;
}
