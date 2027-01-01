import { signal } from "@preact/signals";
import { records, type View } from "../game/view";
import { BUILDINGS, DIFFICULTIES, PERSONALITIES } from "../generated/data";
import { BuildingRecord, Controller, MapKind, PlayerRecord, UnitRecord } from "../generated/interface";
import type { Mission } from "../campaign/missions";
import { createWorldRenderer, type World } from "../renderer";
import { SaveStore, type SaveEntry } from "../saves/store";
import { LocalMatch } from "../simulation/local";
import type { Start } from "../simulation/protocol";
import { configWords, createFailure, createHud, createMenu, createServices, type Objective, type SkirmishSetup } from "../ui";

declare const __VERSION__: string;

const SEAT = 0;
const TILE = 1024;

/** What a match is about, apart from the world itself: enough to restart it, save it and name it. */
interface Plan {
  start: Start;
  map: number;
  seed: string;
  tutorial?: boolean;
  mission?: Mission;
}

/** The demonstration: a finished castle by the river, an army at its gate, and a quiet rival to practise on. */
const SHOWCASE: Plan = {
  start: { config: [128, 11, 0, MapKind.showcase, 2, 100, 0, 0, Controller.human, 0, 0, 2, Controller.computer, 1, PERSONALITIES.indexOf("architect"), DIFFICULTIES.indexOf("beginner")] },
  map: MapKind.showcase,
  seed: "11",
};

/** Owns what is on screen: the menu, or one match with its world, interface and simulation. */
export class App {
  readonly #services = createServices(storage());
  readonly #saves = new SaveStore();
  readonly #missions: readonly Mission[];
  readonly #stage: HTMLElement;
  readonly #interface: HTMLElement;
  /** Takes down the current screen. */
  #leave: () => void = () => undefined;
  /** Counts screens, so that a match that is still loading notices that the player left. */
  #screen = 0;

  constructor(stage: HTMLElement, ui: HTMLElement, missions: readonly Mission[]) {
    this.#stage = stage;
    this.#interface = ui;
    this.#missions = missions;
  }

  menu(): void {
    this.#change();
    this.#leave = createMenu(this.#interface, {
      ...this.#services, saves: this.#saves, version: __VERSION__, missions: this.#missions,
      onStart: (setup, tutorial) => void this.play(skirmish(setup, tutorial)),
      onShowcase: () => void this.play(SHOWCASE),
      onMission: (id) => { const mission = this.#missions.find((one) => one.id === id); if (mission) void this.play(campaign(mission)); },
      onLoad: (id) => void this.load(id),
    });
  }

  showcase(): Promise<void> { return this.play(SHOWCASE); }

  async load(id: string): Promise<void> {
    try {
      const save = await this.#saves.load(id);
      const entry = (await this.#saves.list()).find((one) => one.id === id)!;
      const mission = this.#missions.find((one) => one.id === entry.mission);
      await this.play({ start: { save }, map: entry.map, seed: entry.seed, ...(mission ? { mission } : {}) });
    } catch (error) {
      await this.#failed(error instanceof Error ? error.message : String(error));
    }
  }

  async play(plan: Plan): Promise<void> {
    const screen = this.#change();
    const { settings } = this.#services;
    const { quality, reducedMotion, colorblind } = settings.value;
    const query = new URLSearchParams(location.search);
    const backend = query.get("renderer");
    const sharpness = Number(query.get("sharpness") ?? 1);
    let world: World;
    try {
      world = await createWorldRenderer(this.#stage, { quality, reducedMotion, colorblind, sharpness, ...(backend === "webgl2" || backend === "webgpu" ? { backend } : {}) });
    } catch (error) {
      if (screen === this.#screen) await this.#failed(error instanceof Error ? error.message : String(error), undefined, "renderer");
      return;
    }
    if (screen !== this.#screen) { world.dispose(); return; }

    const match = new LocalMatch(plan.start, SEAT);
    const goals = signal<readonly Objective[]>([]);
    let first = true;
    let won = false;
    match.onView((view) => {
      world.update(view);
      if (first) { first = false; lookHome(world, view); }
      if (!plan.mission) return;
      goals.value = objectives(plan.mission, view, this.#services.localization.language.value);
      if (!won && goals.value.length > 0 && goals.value.every((goal) => goal.done || goal.optional)) { won = true; void this.#saves.completeMission(plan.mission.id).catch(() => undefined); }
    });
    const hud = createHud(this.#interface, {
      ...this.#services, link: match, renderer: world, clock: match, tutorial: plan.tutorial ?? false,
      ...(plan.mission ? { objectives: goals } : {}),
      saves: {
        store: this.#saves, capture: () => match.capture(), load: (id) => void this.load(id),
        details: { map: plan.map, seed: plan.seed, gameVersion: __VERSION__, ...(plan.mission ? { mission: plan.mission.id } : {}) },
      },
      onQuit: () => this.menu(),
      // A continued save can't go back to its beginning, only to the save.
      onRestart: () => void this.play(plan),
    });
    // Nobody should lose a castle while looking at another tab.
    let asleep = false;
    const onVisibility = (): void => {
      if (document.hidden && !match.paused.value) { asleep = true; match.setPaused(true); } else if (!document.hidden && asleep) { asleep = false; match.setPaused(false); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.#leave = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      hud.dispose();
      match.close();
      world.dispose();
    };
    match.onFailure = (message) => void this.#failed(message, plan);
    Object.assign(window, { sod: { match, world, hud } });
  }

  #change(): number {
    this.#leave();
    this.#leave = () => undefined;
    return ++this.#screen;
  }

  /** The match can't go on. Says so, and offers the newest save. */
  async #failed(message: string, plan?: Plan, what: "match" | "renderer" = "match"): Promise<void> {
    console.error(message);
    const screen = this.#change();
    const newest: SaveEntry | undefined = await this.#saves.list().then((list) => list[0], () => undefined);
    if (screen !== this.#screen) return;
    this.#leave = createFailure(this.#interface, {
      ...this.#services, what, message, onMenu: () => this.menu(),
      ...(plan && newest ? { onLoad: () => void this.load(newest.id) } : {}),
    });
  }
}

const skirmish = (setup: SkirmishSetup, tutorial: boolean): Plan => ({ start: { config: configWords(setup) }, map: setup.map, seed: setup.seed, tutorial });
const campaign = (mission: Mission): Plan => ({ start: mission.start, map: mission.map, seed: mission.id, mission });

/** Settings are lost, but the game still runs, where the browser forbids storage. */
function storage(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

function lookHome(world: World, view: View): void {
  const { words } = view;
  let x = (view.size * TILE) / 2;
  let y = x;
  const keep = BUILDINGS.findIndex((def) => def.role === "keep");
  for (const at of records(view.units)) if (UnitRecord.owner(words, at) === view.viewer) { x = UnitRecord.x(words, at); y = UnitRecord.y(words, at); break; }
  for (const at of records(view.buildings)) if (BuildingRecord.owner(words, at) === view.viewer && BuildingRecord.kind(words, at) === keep) { x = (BuildingRecord.x(words, at) + 3) * TILE; y = (BuildingRecord.y(words, at) + 4) * TILE; }
  world.camera.moveTo(x, y, true);
}

function objectives(mission: Mission, view: View, language: "en" | "ar"): Objective[] {
  let done = 0;
  for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === view.viewer) done = PlayerRecord.objectives(view.words, at);
  return mission.goals.map((goal, i) => ({ id: String(i), text: goal[language], done: (done >> i & 1) === 1 }));
}
