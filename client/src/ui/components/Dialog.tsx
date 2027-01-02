import type { ComponentChildren, JSX } from "preact";
import { useId, useLayoutEffect, useRef } from "preact/hooks";
import type { IconName } from "../icons";
import { Layer } from "./overlay";
import { PanelTitle } from "./Panel";
import { ScrollArea } from "./ScrollArea";

const FOCUSABLE = "button, input, [tabindex]";
const focusable = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.tabIndex >= 0 && node.offsetParent !== null);

interface DialogProps {
  title: string;
  icon?: IconName;
  onClose?: (() => void) | undefined;
  size?: "small" | "medium" | "large";
  footer?: ComponentChildren;
  children: ComponentChildren;
}

/** A framed window. Takes focus when it opens, gives it back when it closes, and closes on Escape. */
export function Dialog({ title, icon, onClose, size = "medium", footer, children }: DialogProps): JSX.Element {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // An ordinary effect would return the focus only after the next frame, and a key pressed until then would be lost.
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const root = box.current;
    (root?.querySelector<HTMLElement>("[data-autofocus]") ?? root)?.focus({ preventScroll: true });
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && onClose) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Tab") {
      const nodes = focusable(box.current!);
      const edge = event.shiftKey ? nodes[0] : nodes.at(-1);
      if (document.activeElement === edge || document.activeElement === box.current) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
    }
  };
  return (
    <Layer><div class="sod-veil">
      <div ref={box} role="dialog" aria-modal aria-labelledby={id} tabIndex={-1} class={`sod-window sod-${size}`} onKeyDown={onKeyDown}>
        <PanelTitle title={title} id={id} {...(icon ? { icon } : {})} onClose={onClose} />
        <ScrollArea class="sod-window-body">{children}</ScrollArea>
        {footer && <footer class="sod-window-footer">{footer}</footer>}
      </div>
    </div></Layer>
  );
}
