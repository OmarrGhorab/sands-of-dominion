import { effect, signal } from "@preact/signals";
import type { ComponentChildren, JSX } from "preact";
import { directAudio } from "../../audio/director";
import { PERSONALITIES } from "../../generated/data";
import { ABI_VERSION, Controller } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { InputController } from "../../input/controller";
import { MatchModel, type PlayerInfo } from "../../input/model";
import { Orders } from "../../input/orders";
import { PlacementController } from "../../input/placement";
import type { SaveKind } from "../../saves/store";
import { IconButton, Loading, Minimap, MinimapPainter, Panel, Portrait, Tabs, usePlayerColor } from "../components";
import { PLAYER_COLORS, NEUTRAL_COLOR } from "../art/heraldry";
import { mount } from "../mount";
import { OnlineBanner } from "../screens/online/Banner";
import { titleName } from "../screens/online/Honours";
import type { IconName } from "../icons";
import { BuildingPanel } from "./BuildingPanel";
import { BuildMenu, CATEGORIES, categoryIcon } from "./BuildMenu";
import { HudContext, useHud, useMe, type Hud, type HudOptions, type PanelName } from "./context";
import { Notices, PING_MS } from "./notices";
import { DragBox, Goal, Hints, MatchChat, ModeBanner, OverlayLegend, PauseMenu, Performance, Results, Subtitles, Toasts } from "./Overlays";
import { MatchStatus } from "./MatchStatus";
import { PanelWindow } from "./Panels";
import { Timeline } from "./Timeline";
import { TopBar } from "./TopBar";
import { UnitPanel } from "./UnitPanel";

export type { HudOptions, MatchClock, MatchSaves, Objective } from "./context";

function CenterPanel(): JSX.Element {
  const { model, localization: text, buildCategory, showBuild, placement } = useHud();
  void model.frame.value;
  const { units, building } = model.selection.value;
  const selecting = (units.size > 0 || building !== undefined) && !showBuild.value;
  const body: ComponentChildren = selecting ? (units.size ? <UnitPanel /> : <BuildingPanel key={building} id={building!} />) : <BuildMenu category={buildCategory.value} />;
  if (model.spectating) return <Panel class="sod-center">{selecting ? body : <p class="sod-empty">{text.t("spectate.hint")}</p>}</Panel>;
  const tabs = [
    ...(units.size || building !== undefined ? [{ id: "selection", label: text.t("units.selection"), icon: (units.size ? "army" : "building.keep") as IconName }] : []),
    ...CATEGORIES.map((category) => ({ id: category as string, label: text.t(`category.${category}`), icon: categoryIcon(category) })),
  ];
  return (
    <Panel class="sod-center">
      <Tabs label={text.t("build.label")} tabs={tabs} value={selecting ? "selection" : buildCategory.value} onChange={(tab) => {
        showBuild.value = tab !== "selection";
        if (tab !== "selection") buildCategory.value = tab; else placement.cancel();
      }}>{body}</Tabs>
    </Panel>
  );
}

const LORD_PANELS: readonly { panel: PanelName; icon: IconName; action: "economy" | "military" | "diplomacy" | "research" }[] = [
  { panel: "economy", icon: "scales", action: "economy" }, { panel: "military", icon: "army", action: "military" }, { panel: "diplomacy", icon: "diplomacy", action: "diplomacy" }, { panel: "research", icon: "research", action: "research" },
];
const TAX_WORDS = ["lord.tax.0", "lord.tax.1", "lord.tax.2", "lord.tax.3", "lord.tax.4"] as const;

function LordPanel(): JSX.Element | null {
  const { model, panel, togglePanel, settings, localization: text, nameOf } = useHud();
  const me = useMe();
  if (!me) return null;
  const { bindings } = settings.signal.value;
  const offers = model.players().filter((player) => player.id !== me.id && player.alive && player.offer > 0).length;
  const open = panel.value === "people" || panel.value === "trade" ? "economy" : panel.value;
  return (
    <Panel class="sod-lord">
      <div class="sod-lord-portrait"><Portrait ruler={me.controller === Controller.computer ? PERSONALITIES[me.personality]! : "player"} /></div>
      <div class="sod-lord-text">
        <h2>{nameOf(me)}</h2><p class="sod-second">{text.t("lord.status", { count: me.army, tax: text.t(TAX_WORDS[me.tax] ?? TAX_WORDS[2]) })}</p>
        <div class="sod-lord-buttons">{LORD_PANELS.map(({ panel: name, icon, action }) => <IconButton key={name} icon={icon} label={text.t(`action.${action}`)} keys={chordLabel(bindings[action][0])} showKeys toggle active={open === name} badge={name === "diplomacy" ? offers : undefined} onClick={() => togglePanel(name)} />)}</div>
      </div>
    </Panel>
  );
}

function Console(): JSX.Element {
  const { model, renderer, notices, input } = useHud();
  const colorOf = usePlayerColor();
  const pings = (): { x: number; y: number; age: number }[] => notices.pings.map(({ x, y, at }) => ({ x, y, age: Math.min(1, (performance.now() - at) / PING_MS) }));
  return (
    <div class="sod-console" data-tips-above>
      <Panel class="sod-map"><Minimap model={model} renderer={renderer} colorOf={colorOf} pings={pings} onOrder={(x, y, queue) => input.orderTo({ x, y }, queue)} /></Panel>
      <CenterPanel /><LordPanel />
    </div>
  );
}

function HudRoot({ hud }: { hud: Hud }): JSX.Element {
  void hud.model.frame.value;
  return <>{hud.model.view && <Play hud={hud} />}<Loading renderer={hud.renderer} /></>;
}

function Play({ hud }: { hud: Hud }): JSX.Element {
  return (
    <main class="sod-hud" onPointerUp={(event) => { const button = (event.target as HTMLElement).closest("button"); if (button && !button.matches(":focus-visible")) requestAnimationFrame(() => button.blur()); }}>
      <TopBar />
      <div class="sod-upper"><Goal /><Hints /></div>
      <ModeBanner /><OverlayLegend /><Subtitles /><Toasts /><MatchChat /><Console /><PanelWindow /><DragBox /><Performance /><Timeline /><MatchStatus />
      {hud.online && <OnlineBanner online={hud.online} />}
      <PauseMenu /><Results />
    </main>
  );
}

/** Days between automatic saves. */
const AUTOSAVE_DAYS = 2;
const PREVIEW_PIXELS = 160;

export interface HudHandle { readonly model: MatchModel; readonly input: InputController; dispose(): void }

/**
 * Puts the whole in-match interface over the renderer's canvas: bars, panels, menus, input and match sounds. It reads
 * views from `link` itself. The caller still passes each view to `renderer.update`.
 */
export function createHud(root: HTMLElement, options: HudOptions): HudHandle {
  const { link, renderer, settings, localization: text, audio, saves, clock } = options;
  const model = new MatchModel(link);
  const nameOf = (player: PlayerInfo): string => options.humans?.(player.id)?.name ?? (player.controller === Controller.computer ? text.lord(player.personality) : text.t("lord.player"));
  const titleOf = (player: PlayerInfo): string | undefined => (player.controller === Controller.computer ? text.lordTitle(player.personality) : titleName(text, options.humans?.(player.id)?.look.title ?? ""));
  const notices = new Notices(model, text, audio, nameOf);
  const orders = new Orders(link, (reason) => notices.refused(reason));
  const placement = new PlacementController(link, renderer, orders);
  const painter = new MinimapPainter(model, (seat) => PLAYER_COLORS[seat] ?? NEUTRAL_COLOR);
  const panel: Hud["panel"] = signal(undefined);
  const menu: Hud["menu"] = signal("closed");
  const showPerformance = signal(false);
  const buildCategory = signal<string>("castle");
  const showBuild = signal(false);
  let saving = false;

  const preview = (): string => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PREVIEW_PIXELS;
    painter.paint(canvas.getContext("2d")!, PREVIEW_PIXELS);
    return canvas.toDataURL("image/webp", 0.8);
  };
  const saveGame = async (name: string, id?: string, kind: SaveKind = "manual"): Promise<void> => {
    if (!saves || !model.view || saving) return;
    saving = true;
    try {
      const details = { ...saves.details, name, savedAt: Date.now(), simulation: ABI_VERSION, size: model.size, tick: model.view.tick, day: model.day, season: model.season, preview: preview() };
      await saves.store.save(details, await saves.capture(), kind, id);
      notices.add({ group: "save", tone: "good", icon: "save", title: () => text.t(kind === "auto" ? "saves.autosaved" : "saves.saved") });
    } catch {
      notices.add({ group: "save", tone: "danger", icon: "warning", title: () => text.t("saves.failed"), detail: () => text.t("saves.failed.info") });
    } finally {
      saving = false;
    }
  };

  const togglePanel = (name: PanelName): void => { audio.play(panel.peek() === name ? "close" : "open"); panel.value = panel.peek() === name ? undefined : name; };
  const stepSpeed = (by: number): void => {
    if (!clock) return;
    const speeds = [1, 2, 4];
    clock.setSpeed(speeds[Math.max(0, Math.min(speeds.length - 1, speeds.indexOf(clock.speed.peek()) + by))]!);
  };
  const input = new InputController({
    model, renderer, orders, placement, settings: () => settings.value, ordered: (kind) => audio.play(kind === "select" ? "select" : kind === "move" ? "order" : "orderAttack"),
    closeWindow: () => { const open = panel.peek() !== undefined; panel.value = undefined; return open; },
    actions: {
      economy: () => togglePanel("economy"), military: () => togglePanel("military"), diplomacy: () => togglePanel("diplomacy"), research: () => togglePanel("research"), objectives: () => togglePanel("objectives"),
      performance: () => { showPerformance.value = !showPerformance.peek(); },
      menu: () => { menu.value = "pause"; },
      openBuild: () => { if (showBuild.peek() || (!model.selection.peek().units.size && model.selection.peek().building === undefined)) buildCategory.value = CATEGORIES[(CATEGORIES.indexOf(buildCategory.peek() as (typeof CATEGORIES)[number]) + 1) % CATEGORIES.length]!; showBuild.value = true; audio.play("tab"); },
      demolish: () => { const id = model.selection.peek().building; if (id !== undefined && model.building(id)?.owner === model.viewer) document.querySelector<HTMLElement>(".sod-selection .is-danger")?.click(); },
      jumpToEvent: () => { const place = notices.latest(); if (place) renderer.camera.moveTo(place.x, place.y); },
      pause: () => clock?.setPaused(!clock.paused.peek()), slower: () => stepSpeed(-1), faster: () => stepSpeed(1),
      quickSave: () => void saveGame(text.t("saves.quickName"), undefined, "quick"),
      quickLoad: () => void saves?.store.list().then((list) => { if (list.some((entry) => entry.id === "quick")) saves.load("quick"); else notices.add({ group: "save", tone: "info", icon: "load", title: () => text.t("saves.noQuick") }); }),
    },
  });
  const hud: Hud = { ...options, model, orders, input, placement, notices, panel, menu, showPerformance, buildCategory, showBuild, saveGame, togglePanel, nameOf, titleOf };

  let savedDay = 0;
  const stops = [
    effect(() => { void model.selection.value; showBuild.value = false; }),
    effect(() => { input.enabled = menu.value === "closed"; }),
    effect(() => {
      void model.frame.value;
      placement.recheck();
      savedDay ||= model.day;
      if (settings.value.autosave && saves && model.day >= savedDay + AUTOSAVE_DAYS && !model.spectating) { savedDay = model.day; void saveGame(text.t("saves.autoName", { day: model.day }), undefined, "auto"); }
    }),
    effect(() => {
      const { quality, reducedMotion, colorblind } = settings.signal.value;
      renderer.setQuality(quality);
      renderer.setReducedMotion(reducedMotion);
      renderer.setColorblind(colorblind);
    }),
    directAudio(audio, model, renderer.camera),
    mount(root, options, <HudRoot hud={hud} />, (children) => <HudContext.Provider value={hud}>{children}</HudContext.Provider>),
  ];
  return {
    model, input,
    dispose: () => {
      for (const stop of stops) stop();
      input.dispose();
      placement.cancel();
      notices.dispose();
      model.dispose();
    },
  };
}
