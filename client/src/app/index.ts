import { signal } from "@preact/signals";
import { records, type View } from "../game/view";
import { BUILDINGS, DIFFICULTIES, PERSONALITIES } from "../generated/data";
import { BuildingRecord, Controller, MapKind, PlayerRecord, UnitRecord } from "../generated/interface";
import type { Mission } from "../campaign/missions";
import type { GameLink } from "../game/contract";
import type { MatchInfo } from "../network/online/messages";
import { Online } from "../network/online/online";
import { createWorldRenderer, type World } from "../renderer";
import { SaveStore, type SaveEntry } from "../saves/store";
import { LocalMatch } from "../simulation/local";
import type { Recording, Start } from "../simulation/protocol";
import { configWords, createFailure, createHud, createMenu, createServices, type HudOptions, type MenuScreen, type Objective, type Services, type SkirmishSetup } from "../ui";

declare const __VERSION__: string;

const SEAT = 0;
/** The viewer who sees every realm. */
const OBSERVER = 255;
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
  readonly #online = new Online();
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
    this.#online.onMatch((link, match) => void this.#join(link, match));
    // Without a server everything but the online screens works, and those say so themselves.
    this.#online.resume().catch(() => undefined);
  }

  menu(first?: MenuScreen): void {
    this.#change();
    this.#leave = createMenu(this.#interface, {
      ...this.#services, saves: this.#saves, version: __VERSION__, missions: this.#missions,
      onStart: (setup, tutorial) => void this.play(skirmish(setup, tutorial)),
      onShowcase: () => void this.play(SHOWCASE),
      onMission: (id) => { const mission = this.#missions.find((one) => one.id === id); if (mission) void this.play(campaign(mission)); },
      onLoad: (id) => void this.load(id), online: this.#online, onReplay: (recording) => void this.replay(recording),
    }, first);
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
    const world = await this.#world();
    if (!world) return;
    // A ranked opponent who turns up now would tear this match down.
    if (this.#online.searching.peek()) void this.#online.stopSearching().catch(() => undefined);
    const match = new LocalMatch(plan.start, SEAT);
    const { mission } = plan;
    const goals = signal<readonly Objective[]>([]);
    let won = false;
    if (mission) {
      match.onView((view) => {
        goals.value = objectives(mission, view, this.#services.localization.language.value);
        if (!won && goals.value.length > 0 && goals.value.every((goal) => goal.done || goal.optional)) { won = true; void this.#saves.completeMission(mission.id).catch(() => undefined); }
      });
    }
    this.#show(world, match, {
      clock: match, tutorial: plan.tutorial ?? false,
      ...(mission ? { objectives: goals } : {}),
      saves: {
        store: this.#saves, capture: () => match.capture(), load: (id) => void this.load(id),
        details: { map: plan.map, seed: plan.seed, gameVersion: __VERSION__, ...(mission ? { mission: mission.id } : {}) },
      },
      onQuit: () => this.menu(),
      // A continued save can't go back to its beginning, only to the save.
      onRestart: () => void this.play(plan),
      onReplay: () => void match.record().then((recording) => this.replay(recording)),
    });
    this.#ownTime(match, plan);
  }

  /** Shows a finished match again, with every realm in sight. */
  async replay(recording: Recording): Promise<void> {
    const world = await this.#world();
    if (!world) return;
    const match = new LocalMatch(recording.start, OBSERVER, recording);
    this.#show(world, match, { clock: match, replay: { ticks: recording.ticks, seek: (tick) => match.seek(tick) }, onQuit: () => this.menu(), onRestart: () => match.seek(0) });
    this.#ownTime(match);
  }

  /** A match on the server, as a player or as a spectator. */
  async #join(link: GameLink, { players }: MatchInfo): Promise<void> {
    const world = await this.#world();
    if (!world) { link.close(); return; }
    this.#show(world, link, {
      online: this.#online, onQuit: () => this.menu("online"),
      names: (slot) => { const player = players.find((one) => one.slot === slot); return player?.user ? player.name : undefined; },
    });
  }

  /** The renderer for the next match, or nothing when it failed or the player went elsewhere in the meantime. */
  async #world(): Promise<World | undefined> {
    const screen = this.#change();
    const { quality, reducedMotion, colorblind } = this.#services.settings.value;
    const query = new URLSearchParams(location.search);
    const backend = query.get("renderer");
    const sharpness = Number(query.get("sharpness") ?? 1);
    try {
      const world = await createWorldRenderer(this.#stage, { quality, reducedMotion, colorblind, sharpness, ...(backend === "webgl2" || backend === "webgpu" ? { backend } : {}) });
      if (screen === this.#screen) return world;
      world.dispose();
    } catch (error) {
      if (screen === this.#screen) await this.#failed(error instanceof Error ? error.message : String(error), undefined, "renderer");
    }
    return undefined;
  }

  #show(world: World, link: GameLink, options: Omit<HudOptions, "link" | "renderer" | keyof Services>): void {
    let first = true;
    const stop = link.onView((view) => {
      world.update(view);
      if (first) { first = false; lookHome(world, view); }
    });
    const hud = createHud(this.#interface, { ...this.#services, ...options, link, renderer: world });
    this.#leave = () => {
      stop();
      hud.dispose();
      link.close();
      world.dispose();
    };
    Object.assign(window, { sod: { match: link, world, hud } });
  }

  /** What only a match on this computer needs: it can fail, and it waits for a player who looks at another tab. */
  #ownTime(match: LocalMatch, plan?: Plan): void {
    let asleep = false;
    const onVisibility = (): void => {
      if (document.hidden && !match.paused.value) { asleep = true; match.setPaused(true); } else if (!document.hidden && asleep) { asleep = false; match.setPaused(false); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const leave = this.#leave;
    this.#leave = () => { document.removeEventListener("visibilitychange", onVisibility); leave(); };
    match.onFailure = (message) => void this.#failed(message, plan);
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
