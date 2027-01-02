import { effect, signal, type Signal } from "@preact/signals";
import type { ComponentChildren, JSX } from "preact";
import { EditSession, type Tool } from "../../editor/session";
import { ZOOM, type GameLink, type WorldRenderer } from "../../game/contract";
import type { MapRules } from "../../game/edit";
import { BUILDINGS, UNITS } from "../../generated/data";
import { Controller, Feature, NEUTRAL, Reject, Terrain, UNITS_PER_TILE } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { InputController } from "../../input/controller";
import { MatchModel, type PlayerInfo } from "../../input/model";
import { Orders } from "../../input/orders";
import { PlacementController } from "../../input/placement";
import type { MessageKey } from "../../localization";
import { Button, Dialog, Emblem, Icon, IconButton, KeyCap, Loading, Minimap, MinimapPainter, OrderArt, Panel, ScrollArea, Segmented, Select, Tabs, UnitArt } from "../components";
import { NEUTRAL_COLOR, PLAYER_COLORS } from "../art/heraldry";
import { useText, type Services } from "../context";
import { CATEGORIES, categoryIcon } from "../hud/BuildMenu";
import { rejectKey } from "../hud/notices";
import type { IconName } from "../icons";
import { mount } from "../mount";
import { RulesDialog } from "./Rules";

export interface EditorOptions extends Services {
  link: GameLink;
  renderer: WorldRenderer;
  name: string;
  rules: MapRules;
  /** Keeps the map. Returns false when that failed. */
  onSave: (name: string, rules: MapRules, preview: string) => Promise<boolean>;
  /** Plays the map as it is now. Called after saving. */
  onTest: () => void;
  onQuit: () => void;
}

type Page = "ground" | "nature" | "buildings" | "units";
type Window = "none" | "rules" | "leave";
const BRUSHES = [1, 3, 5, 9, 15] as const;
const COUNTS = [1, 5, 10, 25] as const;
const PREVIEW_PIXELS = 160;
/** Rulers ride out of their own keep when a match allows it, and nobody starts as a prisoner. */
const NOT_PLACED: ReadonlySet<string> = new Set(["ruler", "captive"]);
const FEATURES: readonly [keyof typeof Feature, IconName][] = [["palm", "good.fruit"], ["tree", "good.wood"], ["stone", "good.stone"], ["iron", "good.iron"], ["game", "good.meat"], ["bush", "category.farming"], ["ruin", "building.watchtower"], ["none", "cross"]];

interface State extends EditorOptions {
  session: EditSession; model: MatchModel; input: InputController; placement: PlacementController;
  page: Signal<Page>; tool: Signal<Tool | undefined>; brush: Signal<number>; category: Signal<string>; window: Signal<Window>; title: Signal<string>; goals: Signal<MapRules>;
  saving: Signal<boolean>;
  save: () => Promise<boolean>;
}

const same = (a: Tool | undefined, b: Tool): boolean => JSON.stringify(a) === JSON.stringify(b);

function Card({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: ComponentChildren }): JSX.Element {
  return <button type="button" class={`sod-card${active ? " is-active" : ""}`} aria-pressed={active} onClick={onClick}>{children}<strong>{label}</strong></button>;
}

function Palette({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { page, tool, category, placement, audio } = state;
  const use = (next: Tool): void => { audio.play("click"); placement.cancel(); tool.value = same(tool.peek(), next) ? undefined : next; };
  const count = tool.value?.kind === "units" ? tool.value.count : 5;
  switch (page.value) {
    case "ground": return (
      <ScrollArea horizontal class="sod-cards">
        {(Object.entries(Terrain) as [keyof typeof Terrain, number][]).map(([key, terrain]) => <Card key={key} active={same(tool.value, { kind: "terrain", terrain })} label={text.t(`terrain.${key}`)} onClick={() => use({ kind: "terrain", terrain })}><i class={`sod-swatch is-${key}`} /></Card>)}
        <Card active={same(tool.value, { kind: "height", by: 1 })} label={text.t("editor.raise")} onClick={() => use({ kind: "height", by: 1 })}><Icon name="up" /></Card>
        <Card active={same(tool.value, { kind: "height", by: -1 })} label={text.t("editor.lower")} onClick={() => use({ kind: "height", by: -1 })}><Icon name="minus" /></Card>
      </ScrollArea>
    );
    case "nature": return (
      <ScrollArea horizontal class="sod-cards">
        {FEATURES.map(([key, icon]) => <Card key={key} active={same(tool.value, { kind: "feature", feature: Feature[key] })} label={text.t(`feature.${key}`)} onClick={() => use({ kind: "feature", feature: Feature[key] })}><Icon name={icon} /></Card>)}
      </ScrollArea>
    );
    case "buildings": return (
      <div class="sod-editor-buildings">
        <div role="group" aria-label={text.t("editor.buildings")}>{CATEGORIES.map((one) => <IconButton key={one} size="small" icon={categoryIcon(one)} label={text.t(`category.${one}`)} toggle active={category.value === one} onClick={() => { category.value = one; }} />)}</div>
        <ScrollArea horizontal class="sod-cards" key={category.value}>
          {BUILDINGS.map((def, kind) => def.category === category.value && (
            <Card key={def.key} active={placement.state.value?.kind === kind} label={text.building(kind)} onClick={() => { audio.play("click"); tool.value = undefined; if (placement.state.peek()?.kind === kind) placement.cancel(); else placement.begin(kind); }}><Icon name={`building.${def.key}`} /></Card>
          ))}
        </ScrollArea>
      </div>
    );
    case "units": return (
      <ScrollArea horizontal class="sod-cards">
        {UNITS.map((def, unit) => !NOT_PLACED.has(def.key) && <Card key={def.key} active={tool.value?.kind === "units" && tool.value.unit === unit} label={text.unit(unit)} onClick={() => use({ kind: "units", unit, count })}><UnitArt kind={unit} /></Card>)}
      </ScrollArea>
    );
  }
}

/** Brush, owner and number: whatever the tool in hand needs. */
function ToolOptions({ state }: { state: State }): JSX.Element | null {
  const text = useText();
  const { tool, brush, placement, session, model, settings } = state;
  void model.frame.value;
  const now = tool.value;
  const ghost = placement.state.value;
  if (!now && !ghost) return <Panel class="sod-banner"><Icon name="eye" /><span>{text.t("editor.hint")}</span></Panel>;
  const owned = ghost !== undefined || now?.kind === "units";
  const keep = ghost !== undefined && BUILDINGS[ghost.kind]!.role === "keep";
  const reason = ghost ? ghost.reason : session.refused.value;
  const nobody = { value: NEUTRAL as number, label: text.t("editor.nobody") };
  const owners = [...model.players().map((player) => ({ value: player.id, label: nameOf(state, player), art: <Emblem seat={player.id} personality={player.controller === Controller.computer ? player.personality : undefined} /> })), ...(ghost && !keep ? [nobody] : [])];
  return (
    <Panel class="sod-banner">
      {owned && <Select label={text.t("editor.owner")} hideLabel value={session.owner.value} options={owners} onChange={(owner) => { session.owner.value = owner; }} />}
      {now?.kind === "units" ? <Segmented label={text.t("editor.count")} hideLabel value={now.count} options={COUNTS.map((value) => ({ value: value as number, label: text.number(value) }))} onChange={(count) => { tool.value = { ...now, count }; }} />
        : now && <Segmented label={text.t("editor.brush")} value={brush.value} options={BRUSHES.map((value) => ({ value: value as number, label: text.number(value) }))} onChange={(size) => { brush.value = size; }} />}
      {ghost && <Button size="small" onClick={() => placement.rotate()}>{text.t("action.rotateBuilding")} <KeyCap>{chordLabel(settings.signal.value.bindings.rotateBuilding[0])}</KeyCap></Button>}
      {reason !== Reject.ok && <span class="is-bad"><Icon name="missing" />{text.t(rejectKey(reason))}</span>}
      <Button size="small" onClick={() => { placement.cancel(); tool.value = undefined; }}>{text.t("editor.putAway")}</Button>
    </Panel>
  );
}

const nameOf = ({ localization: text }: State, player: PlayerInfo): string => (player.controller === Controller.computer ? text.lord(player.personality) : text.t("lord.player"));

const PAGES: readonly { id: Page; label: MessageKey; icon: IconName }[] = [{ id: "ground", label: "editor.ground", icon: "building.trench" }, { id: "nature", label: "editor.nature", icon: "good.fruit" }, { id: "buildings", label: "editor.buildings", icon: "building.keep" }, { id: "units", label: "editor.units", icon: "army" }];

function Editor({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { model, renderer, session, page, tool, window, title, goals, placement, saving, save, onTest, onQuit } = state;
  void model.frame.value;
  if (!model.view) return <Loading renderer={renderer} />;
  const colorOf = (seat: number): string => PLAYER_COLORS[seat] ?? NEUTRAL_COLOR;
  const erase: Tool = { kind: "erase" };
  return (
    <main class="sod-hud sod-editor">
      <div class="sod-bottom"><ToolOptions state={state} /></div>
      <div class="sod-console" data-tips-above>
        <Panel class="sod-map"><Minimap model={model} renderer={renderer} colorOf={colorOf} marks={[]} onOrder={() => undefined} /></Panel>
        <Panel class="sod-center">
          <Tabs label={text.t("editor.tools")} tabs={PAGES.map(({ id, label, icon }) => ({ id, label: text.t(label), icon }))} value={page.value} onChange={(next) => { page.value = next; tool.value = undefined; placement.cancel(); }}><Palette state={state} /></Tabs>
        </Panel>
        <Panel class="sod-editor-map">
          <h2><bdi>{title.value}</bdi>{session.changed.value && " *"}</h2>
          <div>
            <IconButton icon="restart" mirror label={text.t("editor.undo")} disabled={!session.canUndo.value} onClick={() => session.undo()} />
            <IconButton icon={<OrderArt order="demolish" />} label={text.t("editor.erase")} toggle active={same(tool.value, erase)} onClick={() => { placement.cancel(); tool.value = same(tool.peek(), erase) ? undefined : erase; }} />
            <IconButton icon="objectives" label={text.t("editor.rules")} onClick={() => { window.value = "rules"; }} />
          </div>
          <div class="sod-editor-actions">
            <Button size="small" icon="save" disabled={saving.value} onClick={() => void save()}>{text.t("saves.save")}</Button>
            <Button size="small" variant="primary" icon="command.play" disabled={saving.value} onClick={() => void save().then((kept) => { if (kept) onTest(); })}>{text.t("editor.test")}</Button>
            <Button size="small" icon="back" onClick={() => { if (session.changed.peek()) window.value = "leave"; else onQuit(); }}>{text.t("editor.leave")}</Button>
          </div>
        </Panel>
      </div>
      {window.value === "rules" && <RulesDialog name={title.value} rules={goals.value} rivals={model.players().filter((player) => player.id !== 0).map((player) => ({ id: player.id, name: nameOf(state, player) }))} onClose={() => { window.value = "none"; }}
        onChange={(name, rules) => { title.value = name; goals.value = rules; session.changed.value = true; }} />}
      {window.value === "leave" && <Dialog size="small" icon="warning" title={text.t("editor.leave")} onClose={() => { window.value = "none"; }} footer={<><Button variant="danger" onClick={onQuit}>{text.t("editor.discard")}</Button><Button variant="primary" autoFocus disabled={saving.value} onClick={() => void save().then((kept) => { if (kept) onQuit(); })}>{text.t("editor.saveLeave")}</Button></>}><p>{text.t("editor.leave.info")}</p></Dialog>}
      <Loading renderer={renderer} />
    </main>
  );
}

/** The map editor over the renderer's canvas. The world behind `link` must be open for editing. */
export function createEditor(root: HTMLElement, options: EditorOptions): { model: MatchModel; dispose(): void } {
  const { link, renderer, settings, localization: text, audio } = options;
  const model = new MatchModel(link);
  const session = new EditSession(link, () => model);
  const orders = new Orders(session, () => audio.play("denied"));
  const placement = new PlacementController(session, renderer, orders);
  renderer.camera.farthest = ZOOM.whole;
  const tool = signal<Tool | undefined>(undefined);
  const brush = signal(3);
  const window: Signal<Window> = signal("none");
  const title = signal(options.name);
  const goals = signal(options.rules);
  const saving = signal(false);
  const abort = new AbortController();
  const painter = new MinimapPainter(model, (seat) => PLAYER_COLORS[seat] ?? NEUTRAL_COLOR, () => renderer.aerial);
  const input = new InputController({
    model, renderer, orders, placement, settings, ordered: () => undefined, closeWindow: () => false,
    actions: { menu: () => { if (tool.peek()) tool.value = undefined; else window.value = "leave"; } },
  });

  // While a tool is in hand the left button paints, and everything else still moves the camera.
  let painting: number | undefined;
  const paint = (event: PointerEvent): void => {
    const pick = renderer.pick(event.clientX, event.clientY);
    if (pick) session.paint(tool.peek()!, { x: Math.floor(pick.x / UNITS_PER_TILE), y: Math.floor(pick.y / UNITS_PER_TILE) }, brush.peek());
  };
  const on = { capture: true, signal: abort.signal };
  addEventListener("pointerdown", (event: PointerEvent) => {
    if (event.target !== renderer.canvas || !tool.peek() || event.button !== 0 || !event.isPrimary || !input.enabled) return;
    event.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur();
    renderer.canvas.setPointerCapture(event.pointerId);
    painting = event.pointerId;
    session.begin();
    paint(event);
  }, on);
  addEventListener("pointermove", (event: PointerEvent) => { if (event.pointerId === painting) { event.stopPropagation(); if (tool.peek()?.kind !== "units") paint(event); } }, on);
  const stop = (event: PointerEvent): void => { if (event.pointerId === painting) { event.stopPropagation(); painting = undefined; session.end(); } };
  addEventListener("pointerup", stop, on);
  addEventListener("pointercancel", stop, on);
  addEventListener("keydown", (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.code !== "KeyZ" || (event.target as HTMLElement).tagName === "INPUT" || window.peek() !== "none") return;
    event.preventDefault();
    event.stopPropagation();
    session.undo();
  }, on);

  const save = async (): Promise<boolean> => {
    if (saving.peek()) return false;
    saving.value = true;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PREVIEW_PIXELS;
    painter.paint(canvas.getContext("2d")!, PREVIEW_PIXELS);
    const kept = await options.onSave(title.peek().trim() || text.t("editor.newName"), goals.peek(), canvas.toDataURL("image/webp", 0.8));
    saving.value = false;
    if (kept) { session.changed.value = false; audio.play("complete"); } else audio.play("denied");
    return kept;
  };
  const state: State = { ...options, session, model, input, placement, page: signal<Page>("ground"), tool, brush, category: signal<string>("castle"), window, title, goals, saving, save };
  const stops = [
    effect(() => { input.enabled = window.value === "none"; }),
    // The keep needs an owner, and nobody can lead soldiers for no one.
    effect(() => { const ghost = placement.state.value; if (session.owner.peek() === NEUTRAL && (tool.value?.kind === "units" || (ghost && BUILDINGS[ghost.kind]!.role === "keep"))) session.owner.value = 0; }),
    effect(() => { void model.frame.value; placement.recheck(); }),
    mount(root, options, <Editor state={state} />),
  ];
  return {
    model,
    dispose: () => {
      for (const end of stops) end();
      abort.abort();
      input.dispose();
      placement.cancel();
      model.dispose();
    },
  };
}
