import type { JSX } from "preact";
import type { Verdict } from "../../simulation/protocol";
import { ARMIES } from "../../generated/data";
import { TICKS_PER_SECOND } from "../../generated/interface";
import { ATTACKS, type Attack } from "../../challenge/trial";
import { useText } from "../context";
import { Tooltip } from "../components";
import { SIDES } from "./CastlePlan";

/** How each army of the lords fared on each side. A cell can show its attack. */
export function TrialTable({ verdicts, onWatch }: { verdicts: readonly (Pick<Verdict, "fell" | "ticks"> | undefined)[]; onWatch?: ((attack: Attack, verdict: Pick<Verdict, "fell" | "ticks">) => void) | undefined }): JSX.Element {
  const text = useText();
  const cell = (at: number): JSX.Element => {
    const attack = ATTACKS[at]!, verdict = verdicts[at];
    if (!verdict) return <td key={at} class="sod-second">…</td>;
    const words = verdict.fell ? text.t("siege.fell", { time: text.duration(verdict.ticks / TICKS_PER_SECOND) }) : text.t("siege.held");
    return <td key={at} class={verdict.fell ? "is-bad" : "is-good"}>{onWatch ? <Tooltip content={() => <p>{text.t("siege.watch")}</p>}><button type="button" class="sod-verdict" aria-label={`${words}. ${text.t("siege.watch")}`} onClick={() => onWatch(attack, verdict)}>{words}</button></Tooltip> : words}</td>;
  };
  return (
    <div class="sod-scroll-table" tabIndex={0} role="group" aria-label={text.t("siege.trial")}>
      <table class="sod-results sod-trial">
        <thead><tr><th scope="col" class="is-name">{text.t("siege.army")}</th>{SIDES.map((side) => <th key={side} scope="col">{text.t(side)}</th>)}</tr></thead>
        <tbody>{ARMIES.map(({ key }, row) => <tr key={key}><th scope="row">{text.t(`siege.army.${key}`)}</th>{SIDES.map((_, side) => cell(row * SIDES.length + side))}</tr>)}</tbody>
      </table>
    </div>
  );
}
