import { effect, signal, type Signal } from "@preact/signals";
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CASTLE_SEAT, YARD_CORNER, type Castle } from "../../challenge/castle";
import { buildingAt, CastleDraft, footprint, KEEP, YARD_SIZE } from "../../challenge/draft";
import { isDone, lasted, Trial, type Attack } from "../../challenge/trial";
import { ZOOM, type GameLink, type Pick as Picked, type WorldRenderer } from "../../game/contract";
import { BUILDINGS, CASTLE_PRICES, CHALLENGE, DUTIES, GARRISON_LIMITS, GARRISON_PRICES, UNITS } from "../../generated/data";
import { Reject, TICKS_PER_SECOND, UNITS_PER_TILE } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { InputController } from "../../input/controller";
import { onUndoKeys, paintOn } from "../../input/hand";
import { MatchModel } from "../../input/model";
import { Orders } from "../../input/orders";
import { PlacementController, type Tile } from "../../input/placement";
import type { Verdict } from "../../simulation/protocol";
import { NEUTRAL_COLOR, PLAYER_COLORS } from "../art/heraldry";
import { Button, Dialog, Icon, IconButton, KeyCap, Loading, Minimap, OrderArt, Panel, ProgressBar, ScrollArea, Segmented, Tabs, TextField, UnitArt } from "../components";
import { useText, type Services } from "../context";
import { rejectKey } from "../hud/notices";
import { mount } from "../mount";
import { TrialTable } from "./TrialTable";

export interface BuilderOptions extends Services {
  link: GameLink;
  renderer: WorldRenderer;
  name: string;
  castle: Castle;
  /** Keeps the castle. Returns false when it only lasts for this visit. */
  onSave: (name: string, castle: Castle) => boolean;
  /** These come after saving. */
  onAttack: () => void;
  onShare: () => void;
  onWatch: (attack: Attack, verdict: Pick<Verdict, "ticks">) => void;
  onQuit: () => void;
}

type Page = "walls" | "men";
type Window = "none" | "name" | "trial" | "leave";
type Tool = { unit: number } | "erase";

const WALLS = [...CASTLE_PRICES].map(([key, price]) => ({ kind: BUILDINGS.findIndex((def) => def.key === key), price }));
const MEN = [...GARRISON_PRICES].map(([key, price]) => ({ unit: UNITS.findIndex((def) => def.key === key), price }));
/** Further out than in a match, so that the whole yard fits on the screen. */
const YARD_ZOOM = 0.62;

interface State extends BuilderOptions {
  draft: CastleDraft; model: MatchModel; input: InputController; placement: PlacementController;
  page: Signal<Page>; tool: Signal<Tool | undefined>; duty: Signal<number>; window: Signal<Window>; title: Signal<string>; renamed: Signal<boolean>;
  save: () => void;
}

const Price = ({ gold }: { gold: number }): JSX.Element => { const text = useText(); return <span class="sod-cost"><span><Icon name="good.gold" />{gold ? text.number(gold) : text.t("siege.free")}</span></span>; };

function Palette({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { page, tool, placement, draft, audio } = state;
  const plan = draft.plan.value;
  if (page.value === "walls") return (
    <ScrollArea horizontal class="sod-cards" key="walls">
      {WALLS.map(({ kind, price }) => {
        const active = placement.state.value?.kind === kind;
        return <button key={kind} type="button" class={`sod-card${active ? " is-active" : ""}`} aria-pressed={active} onClick={() => { audio.play("click"); tool.value = undefined; if (active) placement.cancel(); else placement.begin(kind); }}><Icon name={`building.${BUILDINGS[kind]!.key}`} /><strong>{text.building(kind)}</strong><Price gold={price} /></button>;
      })}
    </ScrollArea>
  );
  const now = tool.value;
  return (
    <ScrollArea horizontal class="sod-cards" key="men">
      {MEN.map(({ unit, price }) => {
        const active = typeof now === "object" && now.unit === unit;
        const limit = GARRISON_LIMITS[unit]!, have = plan.men.filter(([kind]) => kind === unit).length;
        return <button key={unit} type="button" class={`sod-card${active ? " is-active" : ""}`} aria-pressed={active} onClick={() => { audio.play("click"); placement.cancel(); tool.value = active ? undefined : { unit }; }}><UnitArt kind={unit} /><strong>{text.unit(unit)}</strong><Price gold={price} />{(have > 0 || limit > 0) && <small class="sod-number">{limit ? text.t("resource.of", { have, limit }) : text.number(have)}</small>}</button>;
      })}
    </ScrollArea>
  );
}

/** What is in hand, and what it can't do here. */
function ToolOptions({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { tool, duty, placement, draft, settings } = state;
  const now = tool.value, ghost = placement.state.value;
  const reason = ghost && ghost.reason !== Reject.ok ? ghost.reason : draft.refused.value;
  if (!now && !ghost) return <Panel class="sod-banner"><Icon name="eye" /><span>{text.t(draft.plan.value.men.length ? "siege.hint" : "siege.hint.first")}</span></Panel>;
  return (
    <Panel class="sod-banner">
      {typeof now === "object" && <><Segmented label={text.t("siege.duty")} value={duty.value} options={DUTIES.map((key, value) => ({ value, label: text.t(`siege.duty.${key}`) }))} onChange={(next) => { duty.value = next; }} /><p class="sod-second sod-duty">{text.t(`siege.duty.${DUTIES[duty.value]!}.info`)}</p></>}
      {now === "erase" && <><OrderArt order="demolish" /><span>{text.t("siege.erase.info")}</span></>}
      {ghost && <><Icon name={`building.${BUILDINGS[ghost.kind]!.key}`} /><strong>{text.building(ghost.kind)}</strong>{BUILDINGS[ghost.kind]!.drag ? <span class="sod-second">{text.t("place.drag")}</span> : <Button size="small" onClick={() => placement.rotate()}>{text.t("action.rotateBuilding")} <KeyCap>{chordLabel(settings.signal.value.bindings.rotateBuilding[0])}</KeyCap></Button>}</>}
      {reason !== Reject.ok && <span class="is-bad"><Icon name="missing" />{text.t(rejectKey(reason))}</span>}
      <Button size="small" onClick={() => { placement.cancel(); tool.value = undefined; }}>{text.t("editor.putAway")}</Button>
    </Panel>
  );
}

/** The armies of the lords attack the castle as it stands now. */
function TrialDialog({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { draft, window, save, onWatch, onAttack } = state;
  const [trial] = useState(() => new Trial(draft.plan.peek()));
  useEffect(() => () => trial.stop(), [trial]);
  const verdicts = trial.verdicts.value, done = isDone(verdicts);
  const fell = verdicts.filter((one) => one?.fell).length;
  const time = text.duration(lasted(verdicts) / TICKS_PER_SECOND);
  return (
    <Dialog size="large" icon="army" title={text.t("siege.trial")} onClose={() => { window.value = "none"; }} footer={<><Button onClick={() => { window.value = "none"; }}>{text.t("siege.backToWalls")}</Button><Button variant="primary" icon="skirmish" onClick={() => { save(); onAttack(); }}>{text.t("siege.attackIt")}</Button></>}>
      <div class="sod-trial-page">
        <p>{text.t("siege.trial.info", { days: CHALLENGE.days })}</p>
        {trial.failed.value && <p class="sod-alert" role="alert"><Icon name="warning" />{text.t("siege.trial.failed")}</p>}
        {!done && !trial.failed.value && <ProgressBar label={text.t("siege.trial")} tone="action" value={verdicts.filter(Boolean).length} max={verdicts.length} />}
        <TrialTable verdicts={verdicts} onWatch={(attack, verdict) => { save(); onWatch(attack, verdict); }} />
        {done && <p role="status"><strong>{fell ? text.t("siege.trial.fell", { count: fell, of: verdicts.length, time }) : text.t("siege.trial.held")}</strong></p>}
      </div>
    </Dialog>
  );
}

const PAGES = [{ id: "walls", label: "siege.walls", icon: "building.round_tower" }, { id: "men", label: "siege.garrison", icon: "army" }] as const;

function Builder({ state }: { state: State }): JSX.Element {
  const text = useText();
  const { model, renderer, draft, page, tool, window, title, renamed, placement, save, onAttack, onShare, onQuit } = state;
  void model.frame.value;
  if (!model.view) return <Loading renderer={renderer} />;
  const plan = draft.plan.value, spent = draft.cost.value;
  const changed = draft.changed.value || renamed.value;
  const headless = !plan.buildings.some(([kind]) => kind === KEEP);
  const close = (): void => { window.value = "none"; };
  const ready = { disabled: headless, hint: headless ? text.t("siege.needsKeep") : undefined };
  return (
    <main class="sod-hud sod-editor sod-builder">
      <div class="sod-bottom"><ToolOptions state={state} /></div>
      <div class="sod-console" data-tips-above>
        <Panel class="sod-map"><Minimap model={model} renderer={renderer} colorOf={colorOf} marks={[]} onOrder={() => undefined} /></Panel>
        <Panel class="sod-center">
          <Tabs label={text.t("editor.tools")} tabs={PAGES.map(({ id, label, icon }) => ({ id, label: text.t(label), icon }))} value={page.value} onChange={(next) => { page.value = next; tool.value = undefined; placement.cancel(); }}><Palette state={state} /></Tabs>
        </Panel>
        <Panel class="sod-editor-map">
          <h2><bdi>{title.value}</bdi>{changed && " *"}</h2>
          <div>
            <IconButton icon="restart" mirror label={text.t("editor.undo")} keys="Ctrl Z" disabled={!draft.canUndo.value} onClick={() => draft.undo()} />
            <IconButton icon="restart" label={text.t("siege.redo")} keys="Ctrl Y" disabled={!draft.canRedo.value} onClick={() => draft.redo()} />
            <IconButton icon={<OrderArt order="demolish" />} label={text.t("editor.erase")} toggle active={tool.value === "erase"} onClick={() => { placement.cancel(); tool.value = tool.peek() === "erase" ? undefined : "erase"; }} />
            <IconButton icon="campaign" label={text.t("siege.rename")} onClick={() => { window.value = "name"; }} />
            <div class="sod-purse">
              <span><Icon name="good.gold" />{text.t("siege.left", { gold: CHALLENGE.castleGold - spent })}</span>
              <ProgressBar thin label={text.t("siege.purse")} value={CHALLENGE.castleGold - spent} max={CHALLENGE.castleGold} text={text.t("resource.of", { have: CHALLENGE.castleGold - spent, limit: CHALLENGE.castleGold })} />
              <span><Icon name="army" />{text.t("resource.of", { have: plan.men.length, limit: CHALLENGE.castleMen })}</span>
            </div>
          </div>
          <div class="sod-editor-actions">
            <Button size="small" icon="save" onClick={save}>{text.t("saves.save")}</Button>
            <Button size="small" variant="primary" icon="army" {...ready} onClick={() => { placement.cancel(); tool.value = undefined; window.value = "trial"; }}>{text.t("siege.test")}</Button>
            <Button size="small" icon="skirmish" {...ready} onClick={() => { save(); onAttack(); }}>{text.t("siege.attackIt")}</Button>
            <Button size="small" icon="online" {...ready} onClick={() => { save(); onShare(); }}>{text.t("siege.share")}</Button>
            <Button size="small" icon="back" onClick={() => { if (changed) window.value = "leave"; else onQuit(); }}>{text.t("editor.leave")}</Button>
          </div>
        </Panel>
      </div>
      {window.value === "trial" && <TrialDialog state={state} />}
      {window.value === "name" && <Dialog size="small" icon="campaign" title={text.t("siege.rename")} onClose={close} footer={<Button variant="primary" onClick={close}>{text.t("close")}</Button>}><TextField label={text.t("siege.name")} value={title.value} maxLength={40} autoFocus onInput={(name) => { title.value = name; renamed.value = true; }} onSubmit={close} /></Dialog>}
      {window.value === "leave" && <Dialog size="small" icon="warning" title={text.t("editor.leave")} onClose={close} footer={<><Button variant="danger" onClick={onQuit}>{text.t("editor.discard")}</Button><Button variant="primary" autoFocus onClick={() => { save(); onQuit(); }}>{text.t("editor.saveLeave")}</Button></>}><p>{text.t("siege.leave.info")}</p></Dialog>}
      <Loading renderer={renderer} />
    </main>
  );
}
const colorOf = (seat: number): string => PLAYER_COLORS[seat] ?? NEUTRAL_COLOR;

const tileOf = ({ x, y }: { x: number; y: number }): Tile => ({ x: Math.floor(x / UNITS_PER_TILE), y: Math.floor(y / UNITS_PER_TILE) });
/** The tile under the pointer. Up on a wall it is a tile of the wall, although the ground seen behind it is another one. */
export function tileUnder(pick: Picked, plan: Castle, model: MatchModel): Tile {
  const building = pick.building === undefined ? undefined : model.building(pick.building);
  if (!building || !pick.surface) return tileOf(pick);
  const at = tileOf(pick.surface);
  const tiles = footprint(buildingAt(plan, building.x - YARD_CORNER, building.y - YARD_CORNER) ?? [building.kind, building.x - YARD_CORNER, building.y - YARD_CORNER, building.rotation]).map(({ x, y }) => ({ x: x + YARD_CORNER, y: y + YARD_CORNER }));
  const away = (tile: Tile): number => Math.abs(tile.x - at.x) + Math.abs(tile.y - at.y);
  return tiles.reduce((best, tile) => (away(tile) < away(best) ? tile : best));
}

/** The castle builder over the renderer's canvas. The world behind `link` must be a challenge that has not begun. */
export function createBuilder(root: HTMLElement, options: BuilderOptions): { model: MatchModel; draft: CastleDraft; dispose(): void } {
  const { link, renderer, settings, audio, castle } = options;
  const model = new MatchModel(link);
  const draft = new CastleDraft(link, castle);
  const orders = new Orders(draft, () => audio.play("denied"));
  const placement = new PlacementController(draft, renderer, orders);
  const tool = signal<Tool | undefined>(undefined), duty = signal(0);
  const window: Signal<Window> = signal("none");
  const title = signal(options.name), renamed = signal(false);
  const abort = new AbortController();
  renderer.camera.farthest = ZOOM.whole;
  renderer.camera.zoomBy(YARD_ZOOM);
  renderer.setBorder({ x: YARD_CORNER, y: YARD_CORNER, size: YARD_SIZE });
  const leave = (): void => { if (draft.changed.peek() || renamed.peek()) window.value = "leave"; else options.onQuit(); };
  const input = new InputController({
    model, renderer, orders, placement, settings, ordered: () => undefined, closeWindow: () => false,
    actions: { menu: () => { if (tool.peek()) tool.value = undefined; else leave(); } },
  });

  const touched = new Set<number>();
  paintOn(renderer.canvas, {
    ready: () => tool.peek() !== undefined && input.enabled,
    begin: () => { touched.clear(); draft.begin(); }, end: () => draft.end(),
    paint: (clientX, clientY) => {
      const pick = renderer.pick(clientX, clientY), now = tool.peek();
      if (!pick || !now) return;
      const tile = tileUnder(pick, draft.plan.peek(), model), at = tile.y * model.size + tile.x;
      // One stroke of the eraser takes the man, and the next one his wall.
      if (touched.has(at)) return;
      touched.add(at);
      if (now === "erase") draft.erase(tile); else draft.station(now.unit, duty.peek(), tile);
    },
  }, abort.signal);
  onUndoKeys(() => window.peek() === "none", () => draft.undo(), () => draft.redo(), abort.signal);

  const save = (): void => {
    const name = title.peek().trim() || options.localization.t("siege.newName");
    title.value = name;
    options.onSave(name, draft.plan.peek());
    draft.keep();
    renamed.value = false;
    audio.play("complete");
  };
  const state: State = { ...options, draft, model, input, placement, page: signal<Page>("walls"), tool, duty, window, title, renamed, save };
  const stops = [
    effect(() => { input.enabled = window.value === "none"; }),
    effect(() => { void model.frame.value; placement.recheck(); }),
    // Whoever has the chosen duty is shown while soldiers are posted.
    effect(() => {
      void model.frame.value;
      const now = tool.value;
      if (typeof now !== "object") { model.clearSelection(); return; }
      const posts = new Set(draft.plan.value.men.filter((man) => man[4] === duty.value).map(([, x, y]) => (y + YARD_CORNER) * model.size + x + YARD_CORNER));
      const chosen = model.units((_, owner) => owner === CASTLE_SEAT).filter(({ x, y }) => posts.has(Math.floor(y / UNITS_PER_TILE) * model.size + Math.floor(x / UNITS_PER_TILE))).map(({ id }) => id);
      const { units } = model.selection.peek();
      if (units.size !== chosen.length || chosen.some((id) => !units.has(id))) model.select(chosen);
    }),
    mount(root, options, <Builder state={state} />),
  ];
  return {
    model, draft,
    dispose: () => {
      for (const end of stops) end();
      abort.abort();
      input.dispose();
      placement.cancel();
      renderer.setBorder(undefined);
      model.dispose();
    },
  };
}
