export interface Hand {
  /** Whether the left button paints now. */
  ready: () => boolean;
  begin: () => void;
  /** Called where the stroke begins, and with `moved` along the way. */
  paint: (clientX: number, clientY: number, moved: boolean) => void;
  end: () => void;
}

/** While a tool is in hand the left button paints, and everything else still moves the camera. */
export function paintOn(canvas: HTMLCanvasElement, hand: Hand, signal: AbortSignal): void {
  let pointer: number | undefined;
  // Ahead of the controller that listens on the canvas.
  const on = { capture: true, signal };
  addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.target !== canvas || event.button !== 0 || !event.isPrimary || !hand.ready()) return;
    event.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur();
    canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    hand.begin();
    hand.paint(event.clientX, event.clientY, false);
  }, on);
  addEventListener("pointermove", (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    event.stopPropagation();
    hand.paint(event.clientX, event.clientY, true);
  }, on);
  const stop = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) return;
    event.stopPropagation();
    pointer = undefined;
    hand.end();
  };
  addEventListener("pointerup", stop, on);
  addEventListener("pointercancel", stop, on);
}

/** Ctrl or Cmd with Z takes the last stroke back, and with Shift or with Y it comes again. */
export function onUndoKeys(ready: () => boolean, undo: () => void, redo: (() => void) | undefined, signal: AbortSignal): void {
  addEventListener("keydown", (event: KeyboardEvent) => {
    const again = event.code === "KeyY" || (event.code === "KeyZ" && event.shiftKey);
    if (!(event.ctrlKey || event.metaKey) || !(again || event.code === "KeyZ") || (event.target as HTMLElement).tagName === "INPUT" || !ready()) return;
    event.preventDefault();
    event.stopPropagation();
    if (again) redo?.(); else undo();
  }, { capture: true, signal });
}
