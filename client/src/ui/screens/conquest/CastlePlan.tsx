import type { JSX } from "preact";
import type { Piece } from "../../../conquest/war";
import { BUILDINGS } from "../../../generated/data";
import { useText } from "../../context";

const LOOKS: Partial<Record<string, string>> = { wall: "wall", stairs: "wall", gate: "gate", tower: "tower", keep: "keep" };

/** A castle from above, north up. What is broken turns red, and a ruin is only an outline. */
export function CastlePlan({ pieces, standing }: { pieces: readonly Piece[]; standing: number }): JSX.Element | null {
  const text = useText();
  if (pieces.length === 0) return null;
  const parts = pieces.map(({ kind, rotation, health, x, y }) => {
    const def = BUILDINGS[kind]!;
    const [width, height] = rotation & 1 ? [def.size[1], def.size[0]] : def.size;
    return { x, y, width, height, health, look: LOOKS[def.role] ?? "house" };
  });
  const left = Math.min(...parts.map((one) => one.x)) - 1, top = Math.min(...parts.map((one) => one.y)) - 1;
  const right = Math.max(...parts.map((one) => one.x + one.width)) + 1, bottom = Math.max(...parts.map((one) => one.y + one.height)) + 1;
  return (
    <svg class="sod-plan" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} role="img" aria-label={text.t("conquest.castle.plan", { standing: text.percent(standing) })}>
      {/* Ruins lie below what was built over them. */}
      {[...parts].sort((a, b) => a.health - b.health).map((one, i) => <rect key={i} class={`is-${one.look}${one.health === 0 ? " is-ruin" : ""}`} x={one.x + 0.06} y={one.y + 0.06} width={one.width - 0.12} height={one.height - 0.12} style={{ "--whole": `${one.health}%` }} />)}
    </svg>
  );
}
