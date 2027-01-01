import type { JSX } from "preact";
import { useId } from "preact/hooks";
import { PERSONALITIES, UNITS } from "../../generated/data";
import { emblem, NEUTRAL_COLOR, PLAYER_COLORS, PLAYER_COLORS_COLORBLIND, SEAT_DEVICES } from "../art/heraldry";
import { portrait, type Ruler } from "../art/portrait";
import { useServices } from "../context";

export function usePlayerColor(): (seat: number) => string {
  const colors = useServices().settings.signal.value.colorblind ? PLAYER_COLORS_COLORBLIND : PLAYER_COLORS;
  return (seat) => colors[seat] ?? NEUTRAL_COLOR;
}

/** The ruler's shield: seat colour plus a device, so that colour is never the only difference. */
export function Emblem({ seat, personality }: { seat: number; personality?: number | undefined }): JSX.Element {
  const color = usePlayerColor()(seat);
  const device = personality === undefined ? SEAT_DEVICES[seat] ?? "gate" : PERSONALITIES[personality]!;
  return <svg class="sod-emblem" viewBox="0 0 120 140" aria-hidden="true" dangerouslySetInnerHTML={{ __html: emblem(device, color) }} />;
}

export function Portrait({ ruler }: { ruler: Ruler }): JSX.Element {
  const id = useId();
  return <svg class="sod-portrait" viewBox="0 0 124 160" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: portrait(ruler, id) }} />;
}

/** The face of a soldier, or the engine itself. */
export function UnitArt({ kind }: { kind: number }): JSX.Element {
  return <img class="sod-face" src={`/units/${UNITS[kind]!.key}.webp`} alt="" width={192} height={192} decoding="async" draggable={false} />;
}
