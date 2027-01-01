import type { Goal } from "../../game/edit";
import type { Localization } from "../../localization";

/** What a goal asks, in words. Missions of the campaign bring their own. */
export function goalText(text: Localization, { kind, what, amount }: Goal): string {
  switch (kind) {
    case "defeat_rivals": return text.t("goal.defeat_rivals");
    case "stock_good": return text.t("goal.stock_good", { amount, name: text.good(what) });
    case "own_buildings": return text.t("goal.own_buildings", { amount, name: text.building(what) });
    default: return text.t(`goal.${kind}`, { amount });
  }
}
