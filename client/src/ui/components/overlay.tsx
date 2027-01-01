import { signal } from "@preact/signals";
import { createPortal } from "preact/compat";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ComponentChildren, CSSProperties, JSX, RefObject } from "preact";

/** Floating layers leave their parent, which may clip or scroll, but must stay inside the styled, directed root. */
export const layerHost = signal<HTMLElement | undefined>(undefined);

export function Layer({ children }: { children: ComponentChildren }): JSX.Element | null {
  const host = layerHost.value;
  return host ? createPortal(<>{children}</>, host) : null;
}

export type Side = "top" | "bottom" | "inline-end";
export interface Rect { left: number; top: number; right: number; bottom: number }

/** Top-left corner for a box next to `anchor`, flipped or shifted so that it stays on screen. */
export function placeNear(anchor: Rect, box: { width: number; height: number }, screen: { width: number; height: number }, side: Side, rtl: boolean, gap = 8): { left: number; top: number } {
  const clamp = (value: number, size: number, limit: number): number => Math.max(gap, Math.min(value, limit - size - gap));
  if (side === "inline-end") {
    const after = anchor.right + gap;
    const before = anchor.left - gap - box.width;
    const left = rtl ? (before >= gap ? before : after) : after + box.width + gap <= screen.width ? after : before;
    return { left: clamp(left, box.width, screen.width), top: clamp(anchor.top, box.height, screen.height) };
  }
  const above = anchor.top - gap - box.height;
  const below = anchor.bottom + gap;
  const fitsBelow = below + box.height + gap <= screen.height;
  const top = side === "top" ? (above >= gap || !fitsBelow ? above : below) : fitsBelow || above < gap ? below : above;
  return { left: clamp((anchor.left + anchor.right) / 2 - box.width / 2, box.width, screen.width), top: clamp(top, box.height, screen.height) };
}

/** Measures `box` once rendered and keeps it beside the anchor. Hidden until measured. */
export function usePlacement(anchor: Rect | undefined, side: Side, content: unknown): { ref: RefObject<HTMLDivElement | null>; style: CSSProperties } {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const { offsetWidth: width, offsetHeight: height } = ref.current;
    const next = placeNear(anchor, { width, height }, { width: innerWidth, height: innerHeight }, side, getComputedStyle(ref.current).direction === "rtl");
    setAt((old) => (old && old.left === next.left && old.top === next.top ? old : next));
  }, [anchor, side, content]);
  return { ref, style: at ? { left: `${at.left}px`, top: `${at.top}px` } : { left: 0, top: 0, visibility: "hidden" } };
}
