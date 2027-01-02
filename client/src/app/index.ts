import { signal } from "@preact/signals";
import { records, type View } from "../game/view";
import { BUILDINGS, DIFFICULTIES, PERSONALITIES } from "../generated/data";
import { begin, NO_RULES, type MapRules } from "../game/edit";
import { ABI_VERSION, BuildingRecord, Controller, MapKind, Mode, PlayerRecord, TICKS_PER_SECOND, UnitRecord, ViewHeaderRecord } from "../generated/interface";
import { featsOf } from "../campaign/feats";
import type { Mission } from "../campaign/missions";
import type { GameLink } from "../game/contract";
import { sharedBy } from "../game/offices";
import type { MatchInfo } from "../network/online/messages";
import { Online } from "../network/online/online";
import { remember, type Memories } from "../rivals/memory";
import { createWorldRenderer, type World } from "../renderer";
import { SaveStore, type SaveEntry } from "../saves/store";
import { keepGame } from "../offline";
import { LocalMatch } from "../simulation/local";
import type { Recording, Start } from "../simulation/protocol";
import { configWords, createEditor, goalText, createFailure, createHud, createMenu, createServices, type HudOptions, type MenuScreen, type Objective, type Services, type SkirmishSetup } from "../ui";
import { follow, followCampaign } from "./follow";

declare const __VERSION__: string;

const SEAT = 0;
/** The viewer who sees every realm. */
const OBSERVER = 255;
const TILE = 1024;
const NO_TEAM = 255;

/** What a match is about, apart from the world itself: enough to restart it, save it and name it. */
interface Plan {
  start: Start;
  map: number;
  seed: string;
  tutorial?: boolean;
  mission?: Mission;
  /** What a victory counts for. */
  feats?: readonly string[];
  /** A map from the editor. */
  rules?: MapRules;
  /** The same match from the beginning, for rulers who have learned something since. */
  again?: () => Plan;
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
    follow(this.#online.api, this.#online.account, this.#saves, this.#services.settings, this.#missions.map(({ id }) => id));
  }

  menu(first?: MenuScreen): void {
    this.#change();
    this.#leave = createMenu(this.#interface, {
      ...this.#services, saves: this.#saves, version: __VERSION__, missions: this.#missions,
      onStart: (setup, tutorial) => void this.play(skirmish(setup, tutorial, () => this.#services.settings.value.rivals)),
      onShowcase: () => void this.play(SHOWCASE),
      onMission: (id) => { const mission = this.#missions.find((one) => one.id === id); if (mission) void this.play(campaign(mission)); },
      onLoad: (id) => void this.load(id), online: this.#online, onReplay: (recording) => void this.replay(recording),
      onEdit: (map) => void this.edit(map), onPlayMap: (id) => void this.load(id),
    }, first);
  }

  showcase(): Promise<void> { return this.play(SHOWCASE); }

  async load(id: string): Promise<void> {
    try {
      const save = await this.#saves.load(id);
      const { map, seed, rules, editable, mission: played, feats } = await this.#saves.entry(id);
      const mission = this.#missions.find((one) => one.id === played);
      await this.play({ start: { save, ...(editable ? { setup: begin(rules ?? NO_RULES, this.#services.settings.value.rivals) } : {}) }, map, seed, ...(mission ? { mission } : {}), ...(feats ? { feats } : {}), ...(rules ? { rules } : {}) });
    } catch (error) {
      await this.#failed(error instanceof Error ? error.message : String(error));
    }
  }

  async play(plan: Plan): Promise<void> {
    const world = await this.#world();
    if (!world) return;
    // A ranked opponent who turns up now would tear this match down.
    if (this.#online.queue.peek()) void this.#online.stopSearching().catch(() => undefined);
    const match = new LocalMatch(plan.start, SEAT);
    const { mission, rules, feats } = plan;
    const goals = signal<readonly Objective[]>([]);
    const text = this.#services.localization;
    const words = (): readonly string[] => mission?.goals.map((goal) => goal[text.language.value]) ?? rules?.goals.map((goal) => goalText(text, goal)) ?? [];
    const hasGoals = words().length > 0;
    let won = false;
    if (hasGoals) {
      match.onView((view) => {
        goals.value = objectives(words(), view);
        if (mission && !won && goals.value.every((goal) => goal.done)) { won = true; void this.#finished([mission.id], view.tick); }
      });
    }
    if (feats) {
      match.onView((view) => {
        if (!won && hasWon(view)) { won = true; void this.#finished(feats, view.tick); }
      });
    }
    this.#show(world, match, {
      clock: match, tutorial: plan.tutorial ?? false,
      ...(hasGoals ? { objectives: goals } : {}),
      saves: {
        store: this.#saves, capture: () => match.capture(), load: (id) => void this.load(id),
        details: { map: plan.map, seed: plan.seed, gameVersion: __VERSION__, ...(mission ? { mission: mission.id } : {}), ...(feats ? { feats } : {}), ...(rules ? { rules } : {}) },
      },
      onQuit: () => this.menu(),
      // A continued save can't go back to its beginning, only to the save.
      onRestart: () => void this.play(plan.again?.() ?? plan),
      onReplay: () => void match.record().then((recording) => this.replay(recording)),
    });
    this.#ownTime(match, plan);
    this.#learn(match);
  }

  /** The rulers keep what they feel when the match is decided, and again when the player leaves it or closes the page. */
  #learn(match: LocalMatch): void {
    const { settings } = this.#services;
    let newest: View | undefined;
    let over = false;
    const keep = (): void => {
      if (!newest) return;
      const rivals = remember(settings.value.rivals, playersOf(newest), newest.tick / TICKS_PER_SECOND);
      if (rivals !== settings.value.rivals) settings.update({ rivals });
    };
    const stop = match.onView((view) => {
      newest = view;
      if (over || !isOver(view)) return;
      over = true;
      keep();
    });
    addEventListener("pagehide", keep);
    const leave = this.#leave;
    this.#leave = () => { removeEventListener("pagehide", keep); stop(); keep(); leave(); };
  }

  async #finished(what: readonly string[], ticks: number): Promise<void> {
    try {
      for (const one of what) await this.#saves.completeMission(one, ticks);
      if (this.#online.account.peek()) await followCampaign(this.#online.api, this.#saves, this.#missions.map(({ id }) => id));
    } catch { /* Without storage it counts for this visit only, and without a connection the next sign-in tells the account. */ }
  }

  /** Opens the editor on a fresh map, or on one from the store. */
  async edit(from: SkirmishSetup | string): Promise<void> {
    let id = typeof from === "string" ? from : undefined;
    let start: Start;
    let about: { map: number; seed: string; name: string; rules?: MapRules };
    try {
      if (typeof from === "string") {
        start = { save: await this.#saves.load(from) };
        about = await this.#saves.entry(from);
      } else {
        start = { config: configWords(from, Mode.edit) };
        about = { map: from.map, seed: from.seed, name: this.#services.localization.t("editor.newName") };
      }
    } catch (error) {
      await this.#failed(error instanceof Error ? error.message : String(error));
      return;
    }
    const world = await this.#world();
    if (!world) return;
    const match = new LocalMatch(start, OBSERVER);
    const { map, seed } = about;
    const stop = this.#draw(world, match);
    const editor = createEditor(this.#interface, {
      ...this.#services, link: match, renderer: world, name: about.name, rules: about.rules ?? NO_RULES,
      onSave: async (name, rules, preview) => {
        try {
          const details = { name, rules, preview, map, seed, savedAt: Date.now(), gameVersion: __VERSION__, simulation: ABI_VERSION, size: editor.model.size, tick: 0, day: 1, season: 0, editable: true };
          ({ id } = await this.#saves.save(details, await match.capture(), "map", id));
          return true;
        } catch (error) {
          console.error(error);
          return false;
        }
      },
      onTest: () => void this.load(id!),
      onQuit: () => this.menu("maps"),
    });
    this.#leave = () => { stop(); editor.dispose(); match.close(); world.dispose(); };
    match.onFailure = (message) => void this.#failed(message);
    Object.assign(window, { sod: { match, world, hud: editor } });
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
  async #join(link: GameLink, { players, mode, ranked, you }: MatchInfo): Promise<void> {
    const world = await this.#world();
    if (!world) { link.close(); return; }
    const castle = players.find(({ slot }) => slot === you);
    this.#show(world, link, {
      online: this.#online, onQuit: () => this.menu("online"),
      castle: castle && sharedBy(castle, this.#online.account.peek()?.id),
      humans: (slot) => {
        const one = players.find((player) => player.slot === slot && player.user);
        return one?.partner ? { ...one, name: this.#services.localization.t("office.pair", { name: one.name, other: one.partner.name }) } : one;
      },
      // Rooms stay open after their match, so only the queue needs another way in.
      ...(mode === "custom" || you === null ? {} : { onAgain: () => { this.menu("online"); void this.#online.findMatch(mode, ranked).catch(() => undefined); } }),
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

  #draw(world: World, link: GameLink): () => void {
    let first = true;
    return link.onView((view) => {
      world.update(view);
      if (first) { first = false; lookHome(world, view); }
    });
  }

  #show(world: World, link: GameLink, options: Omit<HudOptions, "link" | "renderer" | keyof Services>): void {
    const stop = this.#draw(world, link);
    const hud = createHud(this.#interface, { ...this.#services, ...options, link, renderer: world });
    // What this match itself needs comes first.
    const loaded = setInterval(() => { if (!world.loading) { clearInterval(loaded); keepGame(); } }, 1000);
    this.#leave = () => {
      clearInterval(loaded);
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

const skirmish = (setup: SkirmishSetup, tutorial: boolean, rivals: () => Memories): Plan => ({
  start: { config: configWords(setup, 0, rivals()) }, map: setup.map, seed: setup.seed, tutorial, feats: featsOf(setup), again: () => skirmish(setup, tutorial, rivals),
});
const campaign = (mission: Mission): Plan => ({ start: mission.start, map: mission.map, seed: mission.id, mission });

/** Settings are lost, but the game still runs, where the browser forbids storage. */
function storage(): Storage | undefined {
  try { return localStorage; } catch { return undefined; }
}

function lookHome(world: World, view: View): void {
  const { words } = view;
  const home = view.viewer === OBSERVER ? 0 : view.viewer;
  let x = (view.size * TILE) / 2;
  let y = x;
  const keep = BUILDINGS.findIndex((def) => def.role === "keep");
  for (const at of records(view.units)) if (UnitRecord.owner(words, at) === home) { x = UnitRecord.x(words, at); y = UnitRecord.y(words, at); break; }
  for (const at of records(view.buildings)) if (BuildingRecord.owner(words, at) === home && BuildingRecord.kind(words, at) === keep) { x = (BuildingRecord.x(words, at) + 3) * TILE; y = (BuildingRecord.y(words, at) + 4) * TILE; }
  world.camera.moveTo(x, y, true);
}

const playersOf = (view: View): { controller: number; personality: number; memory: number }[] =>
  [...records(view.players)].map((at) => ({ controller: PlayerRecord.controller(view.words, at), personality: PlayerRecord.personality(view.words, at), memory: PlayerRecord.memory(view.words, at) }));

/** Whether the match is decided, or the player is out of it. */
function isOver(view: View): boolean {
  if (ViewHeaderRecord.winnerTeam(view.words, 0) !== NO_TEAM) return true;
  for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === view.viewer) return !PlayerRecord.alive(view.words, at);
  return false;
}

/** Has the side of whoever looks at this view won? */
function hasWon(view: View): boolean {
  for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === view.viewer) return PlayerRecord.team(view.words, at) === ViewHeaderRecord.winnerTeam(view.words, 0);
  return false;
}

function objectives(goals: readonly string[], view: View): Objective[] {
  let done = 0;
  for (const at of records(view.players)) if (PlayerRecord.id(view.words, at) === view.viewer) done = PlayerRecord.objectives(view.words, at);
  return goals.map((text, i) => ({ id: String(i), text, done: (done >> i & 1) === 1 }));
}
