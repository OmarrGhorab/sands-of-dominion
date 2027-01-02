import type { JSX } from "preact";
import { feelingOf, historyOf, type Feeling as Mood } from "../../rivals/memory";
import { useText } from "../context";
import type { IconName } from "../icons";
import { Icon } from "./Icon";

const LOOKS: Record<Mood, { icon: IconName; tone: string }> = {
  hatred: { icon: "skull", tone: "is-bad" }, grudge: { icon: "fire", tone: "is-warning" }, calm: { icon: "eye", tone: "" }, respect: { icon: "crown", tone: "is-good" }, trust: { icon: "heart", tone: "is-good" },
};

/** What a ruler feels about the player, the deed behind it, and who won how often. */
export function Feeling({ word }: { word: number }): JSX.Element {
  const text = useText();
  const mood = feelingOf(word), { deed, falls, triumphs } = historyOf(word);
  return (
    <p class="sod-feeling">
      <span class={`sod-relation ${LOOKS[mood].tone}`}><Icon name={LOOKS[mood].icon} />{text.t(`feeling.${mood}`)}</span>
      {deed && <span>{text.t(`deed.${deed}`)}</span>}
      {falls + triumphs > 0 && <small>{text.t("rivals.count", { falls, triumphs })}</small>}
    </p>
  );
}
