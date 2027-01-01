import type { ComponentChildren, JSX, TargetedPointerEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

interface ScrollAreaProps { horizontal?: boolean; class?: string; label?: string; children: ComponentChildren }

/**
 * Scrolls with the wheel, touch and keyboard like any browser area, but draws its own brass thumb. The thumb is
 * for the pointer only; keyboard users scroll by moving focus, so it is hidden from assistive technology.
 */
export function ScrollArea({ horizontal = false, class: extra, label, children }: ScrollAreaProps): JSX.Element {
  const view = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ size: 1, at: 0 });
  useEffect(() => {
    const node = view.current!;
    const measure = (): void => {
      const [shown, total, scrolled] = horizontal ? [node.clientWidth, node.scrollWidth, Math.abs(node.scrollLeft)] : [node.clientHeight, node.scrollHeight, node.scrollTop];
      const size = total <= shown + 1 ? 1 : shown / total;
      const at = total <= shown + 1 ? 0 : scrolled / total;
      setThumb((old) => (Math.abs(old.size - size) < 0.001 && Math.abs(old.at - at) < 0.001 ? old : { size, at }));
    };
    const wheel = (event: WheelEvent): void => {
      if (!horizontal || node.scrollWidth <= node.clientWidth || !event.deltaY) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY * (getComputedStyle(node).direction === "rtl" ? -1 : 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(node.firstElementChild!);
    node.addEventListener("scroll", measure, { passive: true });
    node.addEventListener("wheel", wheel, { passive: false });
    measure();
    return () => { observer.disconnect(); node.removeEventListener("scroll", measure); node.removeEventListener("wheel", wheel); };
  }, [horizontal]);

  const drag = (event: TargetedPointerEvent<HTMLDivElement>): void => {
    const node = view.current!;
    const bar = event.currentTarget;
    const from = horizontal ? event.clientX : event.clientY;
    const start = horizontal ? node.scrollLeft : node.scrollTop;
    const ratio = horizontal ? node.scrollWidth / bar.parentElement!.clientWidth : node.scrollHeight / bar.parentElement!.clientHeight;
    bar.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent): void => {
      if (horizontal) node.scrollLeft = start + (next.clientX - from) * ratio;
      else node.scrollTop = start + (next.clientY - from) * ratio;
    };
    const end = (): void => { bar.removeEventListener("pointermove", move); bar.removeEventListener("lostpointercapture", end); };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("lostpointercapture", end);
  };
  const scrolls = thumb.size < 1;
  const length = `${thumb.size * 100}%`;
  const offset = `${thumb.at * 100}%`;
  return (
    <div class={`sod-scroll${horizontal ? " is-horizontal" : ""}${scrolls ? " does-scroll" : ""}${thumb.at > 0.002 ? " has-before" : ""}${thumb.at + thumb.size < 0.998 ? " has-after" : ""}${extra ? ` ${extra}` : ""}`}>
      <div ref={view} class="sod-scroll-view" {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": label } : {})}><div class="sod-scroll-content">{children}</div></div>
      {scrolls && <div class="sod-scroll-bar" aria-hidden="true"><div class="sod-scroll-thumb" onPointerDown={drag} style={horizontal ? { inlineSize: length, insetInlineStart: offset } : { blockSize: length, insetBlockStart: offset }} /></div>}
    </div>
  );
}
