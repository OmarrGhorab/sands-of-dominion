import { computed, effect, signal } from "@preact/signals";
import type { JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { directAudio } from "../../audio/director";
import { ZOOM } from "../../game/contract";
import type { Manner } from "../../audio/speech";
import { ABI_VERSION, Controller } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { InputController } from "../../input/controller";
import { MatchModel, type PlayerInfo } from "../../input/model";
import { Orders } from "../../input/orders";
import { PlacementController } from "../../input/placement";
import type { SaveKind } from "../../saves/store";
import { Icon, IconButton, Loading, Minimap, MinimapPainter, Panel, usePlayerColor } from "../components";
import { PLAYER_COLORS, NEUTRAL_COLOR } from "../art/heraldry";
import { mount } from "../mount";
import { OnlineBanner } from "../screens/online/Banner";
import { titleName } from "../screens/online/Honours";
import { BuildingPanel } from "./BuildingPanel";
import { categoriesOf, type BuildCategory } from "./BuildMenu";
import { HINTS } from "./hints";
import { HudContext, useHud, type Hud, type HudOptions, type PanelName } from "./context";
import { connectCalls } from "./calls";
import { Happenings, onScreen } from "./happenings";
import { Notices } from "./notices";
import { openSpyMatters } from "./Spies";
import { DragBox, Goal, Hints, MatchChat, ModeBanner, OverlayLegend, PauseMenu, Performance, Results, Speech, Subtitles, Toasts } from "./Overlays";
import { MatchStatus } from "./MatchStatus";
import { Rulers } from "./Offices";
import { Bag } from "./Panels";
import { Sky } from "./Sky";
import { Day, Shortages, Watching } from "./Stores";
import { Timeline } from "./Timeline";
import { UnitPanel } from "./UnitPanel";

export type { BattleOptions, HudOptions, MatchClock, MatchSaves, Objective } from "./context";

/** What is selected, and what it can be told. Gone as soon as nothing is, or while the next click is for a building. */
function Selection(): JSX.Element | null {
  const { model, placement, localization: text } = useHud();
  void model.frame.value;
  const { units, building } = model.selection.value;
  const nothing = !units.size && (building === undefined || !model.building(building));
  if (placement.state.value || (nothing && !model.spectating)) return null;
  return <Panel class="sod-context" label={text.t("units.selection")}>{nothing ? <p class="sod-empty">{text.t("spectate.hint")}</p> : units.size ? <UnitPanel /> : <BuildingPanel key={building} id={building!} />}</Panel>;
}

function WorldMap(): JSX.Element {
  const { model, renderer, happenings, input } = useHud();
  return <Panel class="sod-map"><Minimap model={model} renderer={renderer} colorOf={usePlayerColor()} marks={happenings.list.value} onOrder={(x, y, queue) => input.orderTo({ x, y }, queue)} /><Day /><Sky /></Panel>;
}

/** Arrows along the edge of the screen to alarms outside of it. */
function Beacons(): JSX.Element {
  const { renderer, happenings, localization: text } = useHud();
  const host = useRef<HTMLDivElement>(null);
  const alarms = happenings.list.value.filter((mark) => mark.alarm);
  const places = useRef(alarms);
  places.current = alarms;
  const any = alarms.length > 0;
  useEffect(() => {
    const nodes = host.current!.children as HTMLCollectionOf<HTMLElement>;
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(draw);
      const corners = renderer.viewBounds();
      for (const [i, node] of [...nodes].entries()) {
        const at = onScreen(corners, places.current[i]!);
        node.hidden = at.x > 0.02 && at.x < 0.98 && at.y > 0.02 && at.y < 0.98;
        // Where the line from the middle of the screen to the place crosses an oval that stays clear of the corners.
        const [x, y] = [at.x - 0.5, at.y - 0.5];
        const reach = 1 / Math.hypot(x / 0.44, y / 0.36);
        node.style.left = `${50 + x * reach * 100}%`;
        node.style.top = `${48 + y * reach * 100}%`;
        node.style.setProperty("--turn", `${Math.atan2(y * innerHeight, x * innerWidth)}rad`);
      }
    };
    if (any) draw();
    return () => cancelAnimationFrame(frame);
  }, [renderer, any]);
  return <div ref={host} class="sod-beacons">{alarms.map(({ id, x, y, icon, tone, title }) => <button key={id} type="button" hidden class={`sod-beacon is-${tone}`} aria-label={text.t("beacon.go", { name: text.t(title) })} onClick={() => renderer.camera.moveTo(x, y)}><Icon name={icon} /></button>)}</div>;
}

function BagButton(): JSX.Element {
  const { model, settings, toggleBag, localization: text } = useHud();
  void model.frame.value;
  const players = model.players();
  const offers = players.filter((player) => player.id !== model.viewer && player.alive && player.offer > 0).length;
  return <IconButton size="large" icon="bag" label={text.t("action.inventory")} keys={chordLabel(settings.signal.value.bindings.inventory[0])} showKeys badge={model.spectating ? undefined : offers + openSpyMatters(players)} onClick={toggleBag} />;
}

function HudRoot({ hud }: { hud: Hud }): JSX.Element {
  void hud.model.frame.value;
  return <>{hud.model.view && <Play hud={hud} />}<Loading renderer={hud.renderer} /></>;
}

/** The world fills the screen. Its corners hold the map, the menu and the bag, and everything else comes when it is called. */
function Play({ hud }: { hud: Hud }): JSX.Element {
  const { menu, panel, settings, online, localization: text } = hud;
  return (
    <main class="sod-hud" onPointerUp={(event) => { const button = (event.target as HTMLElement).closest("button"); if (button && !button.matches(":focus-visible")) requestAnimationFrame(() => button.blur()); }}>
      {panel.value ? <Bag /> : (
        <>
          <Beacons />
          <div class="sod-start"><WorldMap /><Rulers /><Watching /><Shortages /><Goal /><Hints /></div>
          <div class="sod-top"><OverlayLegend /></div>
          <div class="sod-end"><IconButton icon="settings" label={text.t("menu.title")} keys={chordLabel(settings.signal.value.bindings.menu[0])} showKeys onClick={() => { menu.value = "pause"; }} /><Performance /></div>
          <div class="sod-bottom" data-tips-above><Speech /><Subtitles /><ModeBanner /><Timeline /><Selection /></div>
          <div class="sod-pocket"><MatchChat /><BagButton /></div>
          <DragBox />
        </>
      )}
      <Toasts /><MatchStatus />
      {online && <OnlineBanner online={online} />}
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
  const { link, renderer, settings, localization: text, audio, saves, clock, castle, online } = options;
  const model = new MatchModel(link);
  model.office.value = castle?.office;
  const nameOf = (player: PlayerInfo): string => options.humans?.(player.id)?.name ?? (player.controller === Controller.computer ? text.lord(player.personality) : text.t("lord.player"));
  const titleOf = (player: PlayerInfo): string | undefined => (player.controller === Controller.computer ? text.lordTitle(player.personality) : titleName(text, options.humans?.(player.id)?.look.title ?? ""));
  const notices = new Notices(model, text, audio, nameOf);
  const happenings = new Happenings(model);
  const calls = castle && online && connectCalls({ castle, online, notices, happenings, renderer, localization: text, audio });
  const orders = new Orders(link, (reason) => notices.refused(reason));
  const placement = new PlacementController(link, renderer, orders);
  const painter = new MinimapPainter(model, (seat) => PLAYER_COLORS[seat] ?? NEUTRAL_COLOR, () => renderer.aerial);
  const panel: Hud["panel"] = signal(undefined);
  const menu: Hud["menu"] = signal("closed");
  const showPerformance = signal(false);
  const buildCategory = signal<BuildCategory>(categoriesOf(model)[0]!);
  const hintStep = signal(0);
  const hint = computed(() => (options.tutorial && model.frame.value && settings.signal.value.hints ? HINTS[hintStep.value]?.key : undefined));
  /** Where the bag opens: at the section that was open last. */
  let section: PanelName = "build";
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
  const toggleBag = (): void => togglePanel(panel.peek() ?? (model.spectating ? "economy" : section));
  const stepSpeed = (by: number): void => {
    if (!clock) return;
    const speeds = [1, 2, 4];
    clock.setSpeed(speeds[Math.max(0, Math.min(speeds.length - 1, speeds.indexOf(clock.speed.peek()) + by))]!);
  };
  const ordered = (kind: Manner): void => {
    audio.play(kind === "select" ? "select" : kind === "move" ? "order" : "orderAttack");
    // A click is confirmed before the selection changes, and the new one is who answers.
    queueMicrotask(() => {
      const units = model.selectedUnits();
      if (units.length && units.every((unit) => unit.owner === model.viewer)) audio.speaker.answer(units.map((unit) => unit.kind), kind);
    });
  };
  const input = new InputController({
    model, renderer, orders, placement, settings, ordered,
    called: (call, { x, y }) => calls?.send(call, { x, y }),
    closeWindow: () => { const open = panel.peek() !== undefined; panel.value = undefined; return open; },
    actions: {
      economy: () => togglePanel("economy"), military: () => togglePanel("military"), diplomacy: () => togglePanel("diplomacy"), research: () => togglePanel("research"), objectives: () => togglePanel("objectives"),
      performance: () => { showPerformance.value = !showPerformance.peek(); },
      menu: () => { menu.value = "pause"; },
      inventory: toggleBag,
      showPlace: () => { if (model.office.peek()) input.aim({ order: "call", call: "look" }); },
      openBuild: () => {
        if (model.spectating) return;
        if (panel.peek() === "build") { const order = categoriesOf(model); buildCategory.value = order[(order.indexOf(buildCategory.peek()) + 1) % order.length]!; audio.play("tab"); } else togglePanel("build");
      },
      demolish: () => { const id = model.selection.peek().building; if (id !== undefined && model.building(id)?.owner === model.viewer) document.querySelector<HTMLElement>(".sod-selection .is-danger")?.click(); },
      jumpToEvent: () => { const place = notices.latest(); if (place) renderer.camera.moveTo(place.x, place.y); },
      pause: () => clock?.setPaused(!clock.paused.peek()), slower: () => stepSpeed(-1), faster: () => stepSpeed(1),
      quickSave: () => void saveGame(text.t("saves.quickName"), undefined, "quick"),
      quickLoad: () => void saves?.store.list().then((list) => { if (list.some((entry) => entry.id === "quick")) saves.load("quick"); else notices.add({ group: "save", tone: "info", icon: "load", title: () => text.t("saves.noQuick") }); }),
    },
  });
  const hud: Hud = { ...options, model, orders, input, placement, notices, happenings, panel, menu, showPerformance, buildCategory, hintStep, saveGame, toggleBag, call: (call, spot) => calls?.send(call, spot), nameOf, titleOf };

  let savedDay = 0;
  let state = "here";
  const stops = [
    effect(() => { input.enabled = menu.value === "closed"; }),
    // The server gives every decision to whoever is left alone in a shared castle.
    effect(() => {
      const now = online?.matchState.value;
      if (!castle || !now || now.loading) return;
      const { office, partner: { id, name } } = castle;
      const left = now.left.includes(id), away = now.away.includes(id);
      const next = left ? "left" : away ? "away" : "here";
      if (next === state) return;
      state = next;
      model.office.value = away ? undefined : office;
      input.aim(undefined);
      notices.add({
        group: "partner", tone: away ? "warning" : "good", icon: "friends", title: () => text.t(left ? "office.left" : away ? "office.away" : "office.back", { name }),
        detail: () => text.t(left ? "office.left.info" : away ? "office.away.info" : `office.back.${office}`),
      });
      audio.play("notify");
    }),
    // Told from here and not by the panel with the hint, so that it goes on while the bag is open.
    effect(() => { if (hint.value) audio.speaker.tell(hint.value); else audio.speaker.endStory(); }),
    effect(() => {
      input.edges = panel.value === undefined;
      if (!panel.value) return;
      section = panel.value;
      input.aim(undefined);
    }),
    effect(() => {
      void model.frame.value;
      renderer.camera.farthest = model.spectating ? ZOOM.whole : ZOOM.far;
      placement.recheck();
      savedDay ||= model.day;
      if (settings.value.autosave && saves && model.day >= savedDay + AUTOSAVE_DAYS && !model.spectating) { savedDay = model.day; void saveGame(text.t("saves.autoName", { day: model.day }), undefined, "auto"); }
    }),
    effect(() => {
      const { quality, reducedMotion, colorblind, cameraAngle, freeCamera } = settings.signal.value;
      renderer.camera.tilt = cameraAngle;
      if (!freeCamera) renderer.camera.straighten();
      renderer.setQuality(quality);
      renderer.setReducedMotion(reducedMotion);
      renderer.setColorblind(colorblind);
    }),
    directAudio(audio, model, renderer),
    mount(root, options, <HudRoot hud={hud} />, (children) => <HudContext.Provider value={hud}>{children}</HudContext.Provider>),
  ];
  return {
    model, input,
    dispose: () => {
      for (const stop of stops) stop();
      calls?.stop();
      input.dispose();
      placement.cancel();
      happenings.dispose();
      notices.dispose();
      model.dispose();
    },
  };
}
