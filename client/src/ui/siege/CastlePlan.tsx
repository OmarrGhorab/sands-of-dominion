import type { ComponentChildren, JSX } from "preact";
import type { Castle } from "../../challenge/castle";
import { footprint, YARD_SIZE } from "../../challenge/draft";
import { BUILDINGS } from "../../generated/data";
import { useText } from "../context";
import type { MessageKey } from "../../localization";

/** The camp is on one of these, in the order of the rules: north first, then with the clock. */
export const SIDES: readonly MessageKey[] = ["siege.north", "siege.east", "siege.south", "siege.west"];
const LAYERS: Record<string, string> = { wall: "wall", stairs: "stairs", gate: "gate", tower: "tower", trench: "trench", oil: "oil", keep: "keep" };

/** A castle from straight above, north up, as on the map. Walls of any kind look alike, like the lines of a builder's plan. */
export function CastlePlan({ castle: { buildings, men }, label }: { castle: Castle; label?: string }): JSX.Element {
  return (
    <svg class="sod-plan" viewBox={`-0.5 -0.5 ${YARD_SIZE + 1} ${YARD_SIZE + 1}`} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {buildings.map((one, i) => {
        const tiles = footprint(one), last = tiles.at(-1)!;
        return <rect key={i} class={`is-${LAYERS[BUILDINGS[one[0]]!.role] ?? "wall"}`} x={one[1]} y={one[2]} width={last.x - one[1] + 1} height={last.y - one[2] + 1} />;
      })}
      {men.map(([, x, y], i) => <circle key={i} cx={x + 0.5} cy={y + 0.5} r={0.34} />)}
    </svg>
  );
}

/** The plan with the four sides an army can come from around it. */
export function SidePicker({ side, onChange, children }: { side: number; onChange: (side: number) => void; children: ComponentChildren }): JSX.Element {
  const text = useText();
  return (
    <div class="sod-sides" role="radiogroup" aria-label={text.t("siege.side")} dir="ltr"
      onKeyDown={(event) => {
        const next = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        onChange(next);
        event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
      }}>
      {SIDES.map((name, one) => <button key={name} type="button" role="radio" aria-checked={one === side} tabIndex={one === side ? 0 : -1} class={`sod-side is-${["north", "east", "south", "west"][one]}`} onClick={() => onChange(one)}><span>{text.t(name)}</span></button>)}
      {children}
    </div>
  );
}
