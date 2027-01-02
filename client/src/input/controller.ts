import { effect, signal } from "@preact/signals";
import type { Overlay, Pick, WorldRenderer } from "../game/contract";
import { UNITS } from "../generated/data";
import { Command, Formation } from "../generated/interface";
import type { SettingsStore } from "../ui/settings";
import { actionFor, type Action } from "./bindings";
import { edgePush, exitOf, type Point } from "./edges";
import { hasTorch, middlemost, type MatchModel } from "./model";
import { commands, QUEUE, smartOrder, type Orders } from "./orders";
import type { PlacementController } from "./placement";

/** An order that waits for a click on the map. */
export type Target = { order: "attackMove" | "patrol" | "guard" } | { order: "rally"; building: number };
interface Pinch { distance: number; angle: number; x: number; y: number }
export interface ScreenRect { left: number; top: number; right: number; bottom: number }

const DRAG_START = 6;
const LONG_PRESS_MS = 420;
const DOUBLE_MS = 320;
const KEY_PAN = 1100;
/** The ground in front of the camera stays about under the pointer that turns it. */
const PIXELS_PER_TURN = 420;
const DEGREES_PER_PIXEL = 0.15;
/** How far two fingers twist, in radians, before it counts as more than a shaky pinch. */
const TWIST_START = 0.25;
const OVERLAYS: readonly Overlay[] = ["none", "fertility", "water", "happiness", "height", "defense"];

interface Options {
  model: MatchModel;
  renderer: WorldRenderer;
  orders: Orders;
  placement: PlacementController;
  settings: SettingsStore;
  /** Actions the interface handles, such as opening a panel. Camera and army actions are handled here. */
  actions: Partial<Record<Action, () => void>>;
  /** Closes an open information window. Returns false when none is open. */
  closeWindow: () => boolean;
  /** Feedback for an accepted click, before the engine answers. */
  ordered: (kind: "select" | "move" | "attack") => void;
}

/** Turns mouse, touch and keyboard into selection, camera movement and orders. Listens on the renderer's canvas. */
export class InputController {
  readonly target = signal<Target | undefined>(undefined);
  readonly dragBox = signal<ScreenRect | undefined>(undefined);
  readonly formation = signal<Formation>(Formation.line);
  readonly overlay = signal<Overlay>("none");
  /** Off while a menu or the results screen is open. */
  enabled = true;
  /** Off while the bag covers the world, whose edges are then the edges of the bag. */
  edges = true;

  readonly #held = new Set<Action>();
  readonly #pointers = new Map<number, { x: number; y: number }>();
  readonly #abort = new AbortController();
  #press: { id: number; x: number; y: number; dragged: boolean; shift: boolean } | undefined;
  #panning: number | undefined;
  #turning: number | undefined;
  #pinch: Pinch | undefined;
  #twist = 0;
  #longPress = 0;
  #lastTap = { time: 0, unit: -1 };
  #lastGroup = { time: 0, index: -1 };
  #mouse: (Point & { dx: number; dy: number }) | undefined;
  #cycle = 0;
  #lastFrame = 0;
  #frame = 0;
  readonly #stopSelection: () => void;

  constructor(private readonly o: Options) {
    const canvas = o.renderer.canvas;
    const on = { signal: this.#abort.signal };
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", this.#down, on);
    canvas.addEventListener("pointermove", this.#move, on);
    canvas.addEventListener("pointerup", this.#up, on);
    canvas.addEventListener("pointercancel", this.#cancelPointer, on);
    canvas.addEventListener("wheel", this.#wheel, { ...on, passive: false });
    canvas.addEventListener("contextmenu", (event) => event.preventDefault(), on);
    addEventListener("keydown", this.#keyDown, on);
    addEventListener("keyup", this.#keyUp, on);
    addEventListener("blur", () => { this.#held.clear(); this.#mouse = undefined; }, on);
    addEventListener("pointermove", (event: PointerEvent) => {
      const { clientX: x, clientY: y } = event;
      this.#mouse = event.pointerType === "mouse" ? { x, y, dx: x - (this.#mouse?.x ?? x), dy: y - (this.#mouse?.y ?? y) } : undefined;
    }, on);
    // A quick hand jumps over the edge, into the bar of the browser or onto a second screen, and still means it.
    document.documentElement.addEventListener("pointerleave", () => { if (this.#mouse) this.#mouse = { ...exitOf(this.#mouse, innerWidth, innerHeight), dx: 0, dy: 0 }; }, on);
    this.#stopSelection = effect(() => { const { units, building } = o.model.selection.value; o.renderer.setSelection(units, building); });
    this.#frame = requestAnimationFrame(this.#tick);
  }

  dispose(): void {
    this.#abort.abort();
    this.#stopSelection();
    clearTimeout(this.#longPress);
    cancelAnimationFrame(this.#frame);
  }

  /** Waits for the next map click to finish `target`. */
  aim(target: Target | undefined): void {
    this.o.placement.cancel();
    this.target.value = target;
  }
  /** Drops a pending placement or order. Returns false when there was none. */
  #cancelPending(): boolean {
    if (this.o.placement.active) { this.o.placement.cancel(); return true; }
    if (!this.target.peek()) return false;
    this.target.value = undefined;
    return true;
  }
  #deselect(): boolean {
    const { units, building } = this.o.model.selection.peek();
    if (units.size || building !== undefined) { this.o.model.clearSelection(); return true; }
    return false;
  }
  setFormation(formation: Formation): void {
    this.formation.value = formation;
    const units = this.#commanded();
    if (units.length) void this.o.orders.send(commands.setFormation(units, formation));
  }
  command(order: "hold" | "stop" | "retreat"): void {
    const units = this.#commanded();
    if (units.length) void this.o.orders.send(commands[order](units));
  }
  /** Lights all torches, or puts them out when everybody has one. */
  switchTorches(): void {
    const units = this.#commanded();
    if (units.length && this.o.model.nightTurn !== undefined) void this.o.orders.send(commands.torches(units, !this.o.model.selectedUnits().every(hasTorch)));
  }
  /** Everybody gathers in formation around the middlemost of them. The middle itself may lie in a wall or a lake. */
  regroup(): void {
    const units = this.#commanded();
    const middle = middlemost(this.o.model.selectedUnits());
    if (units.length && middle) this.#give(middle, commands.move(units, middle.x, middle.y, this.formation.peek()), "move");
  }
  setOverlay(overlay: Overlay): void {
    this.overlay.value = overlay;
    this.o.renderer.setOverlay(overlay);
  }
  focusSelection(): void {
    const units = this.o.model.selectedUnits();
    if (units.length) this.o.renderer.camera.moveTo(units.reduce((sum, unit) => sum + unit.x, 0) / units.length, units.reduce((sum, unit) => sum + unit.y, 0) / units.length);
  }
  recallGroup(index: number): void {
    const now = performance.now();
    const group = (this.o.model.groups.peek()[index] ?? []).filter((id) => this.o.model.unit(id));
    if (!group.length) return;
    this.o.model.select(group);
    this.o.ordered("select");
    if (this.#lastGroup.index === index && now - this.#lastGroup.time < DOUBLE_MS) this.focusSelection();
    this.#lastGroup = { time: now, index };
  }

  #commanded(): number[] { return this.o.model.spectating || !this.o.model.may(Command.move) ? [] : [...this.o.model.selection.peek().units]; }

  readonly #down = (event: PointerEvent): void => {
    if (!this.enabled) return;
    (document.activeElement as HTMLElement | null)?.blur();
    this.o.renderer.canvas.setPointerCapture(event.pointerId);
    this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.pointerType === "touch" && this.#pointers.size === 2) return this.#startPinch();
    if (event.button === 1) {
      event.preventDefault();
      if (this.o.settings.value.freeCamera) this.#turning = event.pointerId; else this.#panning = event.pointerId;
      return;
    }
    if (event.button === 2) return this.#secondary(event.clientX, event.clientY, event.shiftKey);
    if (event.button !== 0 || this.#pinch) return;
    this.#press = { id: event.pointerId, x: event.clientX, y: event.clientY, dragged: false, shift: event.shiftKey };
    const pick = this.o.placement.active ? this.o.renderer.pick(event.clientX, event.clientY) : undefined;
    if (pick) this.o.placement.press(pick);
    else if (event.pointerType === "touch") {
      this.#longPress = window.setTimeout(() => {
        if (!this.#press || this.#press.dragged) return;
        this.#press = undefined;
        navigator.vibrate?.(15);
        this.#secondary(event.clientX, event.clientY, false);
      }, LONG_PRESS_MS);
    }
  };

  readonly #move = (event: PointerEvent): void => {
    const last = this.#pointers.get(event.pointerId);
    if (last) this.#pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.#pinch) return this.#movePinch();
    if (this.#panning === event.pointerId && last) { this.o.renderer.camera.pan(last.x - event.clientX, last.y - event.clientY); return; }
    if (this.#turning === event.pointerId && last) {
      const { camera } = this.o.renderer;
      camera.turnBy((last.x - event.clientX) / PIXELS_PER_TURN);
      camera.tilt += (event.clientY - last.y) * DEGREES_PER_PIXEL;
      return;
    }
    if (this.o.placement.active) {
      const pick = this.o.renderer.pick(event.clientX, event.clientY);
      if (pick) this.o.placement.hover(pick);
      return;
    }
    const press = this.#press;
    if (!press || press.id !== event.pointerId) return;
    if (!press.dragged && Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START) return;
    press.dragged = true;
    clearTimeout(this.#longPress);
    if (!this.target.peek()) this.dragBox.value = { left: Math.min(press.x, event.clientX), top: Math.min(press.y, event.clientY), right: Math.max(press.x, event.clientX), bottom: Math.max(press.y, event.clientY) };
  };

  readonly #up = (event: PointerEvent): void => {
    this.#pointers.delete(event.pointerId);
    clearTimeout(this.#longPress);
    if (this.#panning === event.pointerId) { this.#panning = undefined; return; }
    if (this.#turning === event.pointerId) { this.#turning = undefined; this.o.settings.update({ cameraAngle: Math.round(this.o.renderer.camera.tilt) }); return; }
    if (this.#pinch) { if (this.#pointers.size === 0) this.#pinch = undefined; return; }
    const press = this.#press;
    if (!press || press.id !== event.pointerId) return;
    this.#press = undefined;
    const box = this.dragBox.peek();
    this.dragBox.value = undefined;
    if (this.o.placement.active) { void this.o.placement.release(event.shiftKey, event.pointerType === "touch"); return; }
    if (box) return this.#selectBox(box, press.shift);
    const pick = this.o.renderer.pick(event.clientX, event.clientY);
    if (!pick) return;
    if (this.target.peek()) this.#finishTarget(pick, event.shiftKey);
    else this.#click(pick, event.shiftKey);
  };

  readonly #cancelPointer = (event: PointerEvent): void => {
    this.#pointers.delete(event.pointerId);
    clearTimeout(this.#longPress);
    this.#press = undefined;
    this.#panning = this.#turning = undefined;
    this.dragBox.value = undefined;
    if (this.#pointers.size === 0) this.#pinch = undefined;
  };

  #click(pick: Pick, extend: boolean): void {
    const { model } = this.o;
    const unit = pick.unit === undefined ? undefined : model.unit(pick.unit);
    const now = performance.now();
    if (!unit) {
      if (pick.building !== undefined) this.o.ordered("select");
      if (pick.building !== undefined || !extend) model.select([], pick.building);
      return;
    }
    this.o.ordered("select");
    const double = this.#lastTap.unit === unit.id && now - this.#lastTap.time < DOUBLE_MS;
    this.#lastTap = { time: now, unit: unit.id };
    if (double && unit.owner === model.viewer) {
      const { left, top, right, bottom } = this.o.renderer.canvas.getBoundingClientRect();
      model.select(this.o.renderer.pickRect(left, top, right, bottom).filter((id) => model.unit(id)?.kind === unit.kind));
    } else if (extend && unit.owner === model.viewer) {
      const units = new Set(model.selection.peek().units);
      if (!units.delete(unit.id)) units.add(unit.id);
      model.select(units);
    } else model.select([unit.id]);
  }

  #selectBox(box: ScreenRect, extend: boolean): void {
    const { model } = this.o;
    const found = this.o.renderer.pickRect(box.left, box.top, box.right, box.bottom);
    // Soldiers win over villagers caught in the same box, because a box is nearly always meant for the army.
    const soldiers = found.filter((id) => UNITS[model.unit(id)?.kind ?? 0]!.class !== "civilian");
    const units = soldiers.length ? soldiers : found;
    if (units.length) this.o.ordered("select");
    model.select(extend ? [...model.selection.peek().units, ...units] : units);
  }

  #secondary(x: number, y: number, queue: boolean): void {
    if (this.#cancelPending()) return;
    const pick = this.o.renderer.pick(x, y);
    if (pick) this.orderTo(pick, queue);
  }
  /** The plain right-click order, also used by the minimap. */
  orderTo(pick: Pick, queue: boolean): void {
    const order = this.o.model.spectating ? undefined : smartOrder(this.o.model, pick, this.formation.peek(), queue);
    if (!order) return;
    this.#give(pick, order.words, order.mark);
  }
  #give(pick: Pick, command: number[], mark: "move" | "attack"): void {
    this.o.renderer.showOrder(pick.x, pick.y, mark);
    this.o.ordered(mark);
    void this.o.orders.send(command);
  }
  #finishTarget(pick: Pick, queue: boolean): void {
    const target = this.target.peek()!;
    const units = this.#commanded();
    const flags = queue ? QUEUE : 0;
    if (target.order === "rally") this.#give(pick, commands.setRally(target.building, pick.x, pick.y), "move");
    else if (target.order === "attackMove") this.#give(pick, commands.attackMove(units, pick.x, pick.y, this.formation.peek(), flags), "attack");
    else if (target.order === "patrol") this.#give(pick, commands.patrol(units, pick.x, pick.y, this.formation.peek(), flags), "move");
    else if (pick.building !== undefined) this.#give(pick, commands.guard(units, pick.building, flags), "move");
    else return; // Guarding needs a building: keep waiting for one.
    if (!queue) this.target.value = undefined;
  }

  #rotate(quarterTurns: number): void { if (this.o.settings.value.freeCamera) this.o.renderer.camera.rotateBy(quarterTurns); }

  #startPinch(): void {
    clearTimeout(this.#longPress);
    this.#press = undefined;
    this.dragBox.value = undefined;
    this.#pinch = this.#pinchNow();
    this.#twist = 0;
  }
  #pinchNow(): Pinch {
    const [a, b] = [...this.#pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { distance: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  #movePinch(): void {
    if (this.#pointers.size < 2) return;
    const next = this.#pinchNow();
    const last = this.#pinch!;
    const { camera } = this.o.renderer;
    camera.pan(last.x - next.x, last.y - next.y);
    const turned = Math.atan2(Math.sin(next.angle - last.angle), Math.cos(next.angle - last.angle));
    this.#twist += turned;
    if (Math.abs(this.#twist) > TWIST_START && this.o.settings.value.freeCamera) camera.turnBy(turned / (Math.PI / 2));
    camera.zoomBy(next.distance / last.distance, next.x, next.y);
    this.#pinch = next;
  }

  readonly #wheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (!this.enabled) return;
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 30 : event.deltaY;
    this.o.renderer.camera.zoomBy(Math.exp(-Math.max(-240, Math.min(240, pixels)) * 0.0014), event.clientX, event.clientY);
  };

  readonly #keyDown = (event: KeyboardEvent): void => {
    if (!this.enabled || event.defaultPrevented) return;
    const focused = event.target as HTMLElement | null;
    const inControl = !!focused?.closest?.("button, input, [role=slider], [role=listbox]");
    if (focused?.tagName === "INPUT" || (inControl && (event.code === "Space" || event.code === "Enter" || event.code === "Tab"))) return;
    // Tab opens the bag, so Shift+Tab is the way from the world to the buttons around it.
    if (event.code === "Tab" && event.shiftKey) return;
    const digit = /^Digit([0-9])$/.exec(event.code);
    if (digit) {
      const index = Number(digit[1]);
      if (event.ctrlKey || event.metaKey) { event.preventDefault(); const units = this.#commanded(); if (units.length) { this.o.model.setGroup(index, units); this.o.ordered("select"); } }
      else if (!event.altKey && !event.repeat) this.recallGroup(index);
      return;
    }
    const action = actionFor(this.o.settings.value.bindings, event);
    if (!action) return;
    event.preventDefault();
    if (action.startsWith("camera")) { this.#held.add(action); return; }
    if (!event.repeat || action === "zoomIn" || action === "zoomOut") this.run(action);
  };
  readonly #keyUp = (event: KeyboardEvent): void => {
    for (const action of this.#held) if (this.o.settings.value.bindings[action].includes(event.code)) this.#held.delete(action);
  };

  run(action: Action): void {
    const { renderer, model, placement } = this.o;
    const selected = this.#commanded().length > 0;
    switch (action) {
      case "rotateLeft": return this.#rotate(-1);
      case "rotateRight": return this.#rotate(1);
      case "zoomIn": return renderer.camera.zoomBy(1.2);
      case "zoomOut": return renderer.camera.zoomBy(1 / 1.2);
      case "attackMove": case "patrol": case "guard": if (selected) this.aim({ order: action }); return;
      case "hold": case "stop": case "retreat": return this.command(action);
      case "regroup": return this.regroup();
      case "torches": return this.switchTorches();
      case "rotateBuilding": return placement.rotate();
      case "selectArmy": { const army = model.ownArmy(); if (army.length) { model.select(army.map((unit) => unit.id)); this.o.ordered("select"); } return; }
      // Once takes the ruler in hand, and again goes to where they are.
      case "selectRuler": {
        const ruler = model.unit(model.me()?.ruler ?? 0);
        if (!ruler) return;
        const { units } = model.selection.peek();
        if (units.size === 1 && units.has(ruler.id)) return this.focusSelection();
        model.select([ruler.id]);
        this.o.ordered("select");
        return;
      }
      case "cycleSelection": {
        const units = model.selectedUnits();
        const unit = units[this.#cycle++ % units.length];
        if (unit) renderer.camera.moveTo(unit.x, unit.y);
        return;
      }
      case "cycleOverlay": return this.setOverlay(OVERLAYS[(OVERLAYS.indexOf(this.overlay.peek()) + 1) % OVERLAYS.length]!);
      // Escape peels one layer at a time: pending click, open window, selection, and only then the menu.
      case "menu": if (!this.#cancelPending() && !this.o.closeWindow() && !this.#deselect()) this.o.actions.menu?.(); return;
      default: this.o.actions[action]?.();
    }
  }

  readonly #tick = (now: number): void => {
    this.#frame = requestAnimationFrame(this.#tick);
    const seconds = Math.min(0.1, (now - this.#lastFrame) / 1000);
    this.#lastFrame = now;
    if (!this.enabled) return;
    let x = (this.#held.has("cameraRight") ? 1 : 0) - (this.#held.has("cameraLeft") ? 1 : 0);
    let y = (this.#held.has("cameraDown") ? 1 : 0) - (this.#held.has("cameraUp") ? 1 : 0);
    const settings = this.o.settings.value;
    const mouse = this.#mouse;
    if (settings.edgeScroll && this.edges && mouse && this.#panning === undefined && this.#turning === undefined && document.hasFocus()) {
      const push = edgePush(mouse, innerWidth, innerHeight);
      x += push.x;
      y += push.y;
    }
    if (!x && !y) return;
    const speed = (KEY_PAN * settings.cameraSpeed * seconds) / Math.hypot(x, y);
    this.o.renderer.camera.pan(x * speed, y * speed);
  };
}
