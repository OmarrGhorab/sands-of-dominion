import { signal } from "@preact/signals";
import { cloneElement, type ComponentChildren, type HTMLAttributes, type JSX, type TargetedFocusEvent, type TargetedPointerEvent, type VNode } from "preact";
import { useEffect, useId, useRef } from "preact/hooks";
import { Layer, usePlacement, type Rect, type Side } from "./overlay";

interface Tip { owner: string; anchor: Rect; side: Side; content: () => ComponentChildren }
const shown = signal<Tip | undefined>(undefined);
const DELAY = 180;
const LONG_PRESS = 450;

export const hideTooltip = (): void => { shown.value = undefined; };

interface TooltipProps {
  content: () => ComponentChildren;
  side?: Side;
  children: VNode<HTMLAttributes<HTMLElement>>;
}

/** Explains its one child on hover, keyboard focus and long touch. */
export function Tooltip({ content, side = "top", children }: TooltipProps): VNode {
  const id = useId();
  const timer = useRef<number>(0);
  const latest = useRef(content);
  latest.current = content;
  const close = (): void => {
    clearTimeout(timer.current);
    if (shown.peek()?.owner === id) hideTooltip();
  };
  const open = (target: HTMLElement, delay: number): void => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (!target.isConnected) return;
      const { left, right, bottom, ...box } = target.getBoundingClientRect().toJSON() as Rect;
      // Tips of a dense bar stand clear of the whole bar instead of covering its next row.
      const bar = target.closest("[data-tips-above]");
      const top = bar ? bar.getBoundingClientRect().top : box.top;
      shown.value = { owner: id, anchor: { left, top, right, bottom }, side, content: () => latest.current() };
    }, delay);
  };
  useEffect(() => close, []);
  return cloneElement(children, {
    "aria-describedby": shown.value?.owner === id ? `${id}-tip` : undefined,
    onPointerEnter: (event: TargetedPointerEvent<HTMLElement>) => { if (event.pointerType !== "touch") open(event.currentTarget, DELAY); },
    onPointerLeave: close,
    onPointerDown: (event: TargetedPointerEvent<HTMLElement>) => { if (event.pointerType === "touch") open(event.currentTarget, LONG_PRESS); else close(); },
    onPointerUp: () => clearTimeout(timer.current),
    onFocus: (event: TargetedFocusEvent<HTMLElement>) => { if (event.currentTarget.matches(":focus-visible")) open(event.currentTarget, 0); },
    onBlur: close,
  });
}

/** Renders the one visible tooltip. Mounted once. */
export function TooltipLayer(): JSX.Element | null {
  const tip = shown.value;
  const { ref, style } = usePlacement(tip?.anchor, tip?.side ?? "top", tip);
  if (!tip) return null;
  return <Layer><div ref={ref} id={`${tip.owner}-tip`} role="tooltip" class="sod-tooltip" style={style}>{tip.content()}</div></Layer>;
}
