import type { JSX } from "preact";
import { useCallback, useId } from "preact/hooks";
import { PERSONALITIES, UNITS, type PersonalityKey } from "../../generated/data";
import { Formation } from "../../generated/interface";
import { emblem, NEUTRAL_COLOR, PLAYER_COLORS, PLAYER_COLORS_COLORBLIND, SEAT_DEVICES } from "../art/heraldry";
import { cloth } from "../art/honours";
import { BANNERS } from "../../generated/progression";
import type { Rank } from "../../network/progress";
import { useServices } from "../context";

export function usePlayerColor(): (seat: number) => string {
  const colors = useServices().settings.signal.value.colorblind ? PLAYER_COLORS_COLORBLIND : PLAYER_COLORS;
  return useCallback((seat) => colors[seat] ?? NEUTRAL_COLOR, [colors]);
}

/** The ruler's shield: seat colour plus a device, so that colour is never the only difference. */
export function Emblem({ seat, personality }: { seat: number; personality?: number | undefined }): JSX.Element {
  const color = usePlayerColor()(seat);
  const device = personality === undefined ? SEAT_DEVICES[seat] ?? "gate" : PERSONALITIES[personality]!;
  return <svg class="sod-emblem" viewBox="0 0 120 140" aria-hidden="true" dangerouslySetInnerHTML={{ __html: emblem(device, color) }} />;
}

/** The face of a ruler. */
export function Portrait({ ruler }: { ruler: PersonalityKey | "player" }): JSX.Element {
  return <img class="sod-portrait" src={`/rulers/${ruler}.webp`} alt="" width={480} height={620} decoding="async" draggable={false} />;
}

/** The face of a soldier, or the engine itself. */
export function UnitArt({ kind }: { kind: number }): JSX.Element {
  return <img class="sod-face" src={`/units/${UNITS[kind]!.key}.webp`} alt="" width={192} height={192} decoding="async" draggable={false} />;
}

export const ORDER_PICTURES = [
  "attackMove", "patrol", "guard", "hold", "stop", "retreat", "torches", "powerRally", "powerCharge", "powerStand", ...(Object.keys(Formation) as (keyof typeof Formation)[]),
  "openGate", "closeGate", "pourOil", "pauseWork", "resumeWork", "rally", "upgrade", "repair", "demolish",
  "trade", "diplomacy", "research", "military",
] as const;

/** What soldiers and buildings are told to do: a picture on glass, made by `studio/characters/orders.py`. */
export function OrderArt({ order }: { order: (typeof ORDER_PICTURES)[number] }): JSX.Element {
  return <img class="sod-order" src={`/orders/${order}.webp`} alt="" width={192} height={192} decoding="async" draggable={false} />;
}

/** The medal of a rank, made by `studio/characters/medals.py`. Without a rank yet, its empty place. */
export function Medal({ rank }: { rank: Rank | undefined }): JSX.Element {
  if (rank) return <img class="sod-medal" src={`/medals/${rank.tier}${rank.division ? `-${rank.division}` : ""}.webp`} alt="" decoding="async" draggable={false} />;
  return <svg class="sod-medal" viewBox="0 0 120 140" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="none" stroke="currentColor" stroke-width="4" stroke-dasharray="10 9" /></svg>;
}

/** A player's banner, by its number in the profile. */
export function Cloth({ banner }: { banner: number }): JSX.Element {
  const id = useId();
  return <svg class="sod-cloth" viewBox="0 0 120 176" aria-hidden="true" dangerouslySetInnerHTML={{ __html: cloth((BANNERS[banner] ?? BANNERS[0]!).key, id) }} />;
}
