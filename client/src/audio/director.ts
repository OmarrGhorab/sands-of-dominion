import type { WorldRenderer } from "../game/contract";
import { isPredator } from "../game/beasts";
import { BUILDINGS, UNITS } from "../generated/data";
import { Anim, BuildingFlag, EventKind, ProjectileKind, Terrain, UNITS_PER_TILE, WEATHER } from "../generated/interface";
import { tileOf, type GameEvent, type MatchModel } from "../input/model";
import type { AudioEngine, Sound } from "./engine";
import { directSpeech } from "./heralds";
import type { Mood } from "./music";
import { cries } from "./town";

const EVENT_SOUNDS: Partial<Record<number, Sound>> = {
  [EventKind.buildingPlaced]: "place", [EventKind.buildingCompleted]: "complete", [EventKind.buildingDestroyed]: "collapse", [EventKind.wallBreached]: "collapse",
  [EventKind.fireStarted]: "ignite", [EventKind.unitDied]: "cry", [EventKind.lionsProwl]: "lion",
};
/** What struck, as an impact names it: a building torn down by its owner, a blow by hand against one, or a projectile. Plain arrows and bolts, which have the first two numbers, are not reported. */
const IMPACTS: Partial<Record<number, Sound>> = { 0: "collapse", 1: "pick", [ProjectileKind.fireArrow]: "arrowHit", [ProjectileKind.boulder]: "boulder", [ProjectileKind.oil]: "ignite" };
/** What work sounds like, by what stands nearby. Everybody else hammers. */
const TOOLS: Partial<Record<string, Sound>> = { lumber_camp: "chop", stone_quarry: "pick", iron_mine: "pick" };
/** The sound of an event, if it has one. Engines of war and gazelles end without a cry, a lion roars once more: in that event the lowest byte of `a` is the kind. */
export function soundOf({ kind, a }: GameEvent): Sound | undefined {
  if (kind === EventKind.unitDied) {
    const dead = UNITS[a & 255];
    if (dead?.key === "lion") return "lion";
    if (dead?.class === "siege" || dead?.class === "beast") return undefined;
  }
  return kind === EventKind.impact ? IMPACTS[a] : EVENT_SOUNDS[kind];
}
const CALM_AFTER = 18_000;
const HEARING = 22;
const LISTEN_MS = 250;

/** How dangerous the moment is, from when fighting was last seen and whether enemies are in sight. */
export function moodFor(sinceFight: number, enemiesNear: number): Mood {
  if (sinceFight < CALM_AFTER) return "battle";
  return enemiesNear > 3 ? "tension" : "peace";
}

/** Listens to the match and decides what the camera would hear. Returns the function that stops it. */
export function directAudio(audio: AudioEngine, model: MatchModel, world: Pick<WorldRenderer, "camera" | "bystanders">): () => void {
  const { camera } = world;
  /** Whether each gate stood open when last looked at. */
  const gates = new Map<number, boolean>();
  let lastFight = -CALM_AFTER;
  let over = false;

  const onEvents = (events: readonly GameEvent[]): void => {
    for (const event of events) {
      const sound = soundOf(event);
      // A crowd at a wall strikes it many times a second.
      if (sound && (sound !== "pick" || Math.random() < 0.15)) audio.playAt(sound, event.x / UNITS_PER_TILE, event.y / UNITS_PER_TILE);
      if ((event.kind === EventKind.underAttack || event.kind === EventKind.wallBreached) && event.player === model.viewer) lastFight = performance.now();
    }
  };

  const listen = (): void => {
    audio.listener = { x: camera.x / UNITS_PER_TILE, y: camera.y / UNITS_PER_TILE, zoom: camera.zoom, rotation: camera.rotation };
    const { x, y } = audio.listener;
    const near = (px: number, py: number): boolean => Math.abs(px - x) < HEARING && Math.abs(py - y) < HEARING;

    const tools = model.buildings((kind) => TOOLS[BUILDINGS[kind]!.key] !== undefined).map(({ kind, x, y }) => ({ x, y, sound: TOOLS[BUILDINGS[kind]!.key]! }));
    let fighting = 0;
    let enemies = 0;
    let marching = 0;
    let marched = false;
    for (const unit of model.units(() => true)) {
      const ux = unit.x / UNITS_PER_TILE;
      const uy = unit.y / UNITS_PER_TILE;
      const def = UNITS[unit.kind]!;
      if (def.class !== "civilian" && model.relationTo(unit.owner) === "enemy") enemies++;
      if (!near(ux, uy)) continue;
      if (def.class === "beast") {
        if (isPredator(unit.kind) && Math.random() < (unit.anim === Anim.attack ? 0.06 : 0.004)) audio.playAt("lion", ux, uy);
        continue;
      }
      if (unit.anim === Anim.attack) {
        fighting++;
        if (Math.random() < 0.05) audio.playAt(Math.random() < 0.7 ? "swordClash" : "shieldHit", ux, uy);
      } else if (unit.anim === Anim.shoot) {
        fighting++;
        if (Math.random() < 0.08) audio.playAt(def.class === "siege" ? "catapult" : Math.random() < 0.7 ? "arrow" : "arrowHit", ux, uy);
      } else if (unit.anim === Anim.walk) {
        if (def.class === "cavalry") { if (Math.random() < 0.02) audio.playAt(Math.random() < 0.9 ? "hooves" : "neigh", ux, uy); }
        else if (def.key === "caravan") { if (Math.random() < 0.02) audio.playAt("camel", ux, uy); }
        else if (def.class !== "civilian") marching++;
        if (marching > 7 && !marched) { marched = true; if (Math.random() < 0.3) audio.playAt("march", ux, uy); }
      } else if (unit.anim === Anim.work && Math.random() < 0.015) audio.playAt(tools.find((place) => Math.hypot(place.x - ux, place.y - uy) < 9)?.sound ?? "hammer", ux, uy);
      else if (unit.anim === Anim.repair && Math.random() < 0.015) audio.playAt("hammer", ux, uy);
    }
    if (fighting > 2) lastFight = performance.now();

    const town = world.bystanders();
    for (const { sound, x: ux, y: uy } of cries(town, LISTEN_MS, model.night > 128)) audio.playAt(sound, ux / UNITS_PER_TILE, uy / UNITS_PER_TILE);
    let drum = 0;
    for (const one of town) if (one.key === "musician" && one.act === "work") drum = Math.max(drum, 1 - Math.hypot(one.x / UNITS_PER_TILE - x, one.y / UNITS_PER_TILE - y) / HEARING);

    let market = 0;
    let fire = 0;
    for (const building of model.buildings(() => true)) {
      const { key, role } = BUILDINGS[building.kind]!;
      if (role === "gate") {
        const open = (building.flags & BuildingFlag.gateOpen) !== 0;
        if ((gates.get(building.id) ?? open) !== open) audio.playAt("gate", building.x, building.y);
        gates.set(building.id, open);
      }
      if (!near(building.x, building.y)) continue;
      if (key === "market" || key === "public_square" || key === "tavern") market = Math.max(market, 1 - Math.hypot(building.x - x, building.y - y) / HEARING);
      if (building.fire) fire = Math.min(1, fire + 0.35);
      if (building.workers && (key === "blacksmith" || key === "armor_workshop") && Math.random() < 0.08) audio.playAt("hammer", building.x, building.y);
      if (key === "stable" && Math.random() < 0.006) audio.playAt("neigh", building.x, building.y);
    }

    let water = 0;
    let green = 0;
    let sampled = 0;
    for (let dy = -12; dy <= 12; dy += 4) {
      for (let dx = -12; dx <= 12; dx += 4) {
        const tx = tileOf(camera.x) + dx;
        const ty = tileOf(camera.y) + dy;
        if (tx < 0 || ty < 0 || tx >= model.size || ty >= model.size) continue;
        const terrain = model.terrain[ty * model.size + tx]!;
        sampled++;
        if (terrain === Terrain.shallow || terrain === Terrain.water || terrain === Terrain.deep) water++;
        if (terrain === Terrain.grass || terrain === Terrain.fertile) green++;
      }
    }
    const closeness = Math.min(1, camera.zoom);
    const weather = WEATHER[model.weather];
    audio.setBed("wind", 0.55 - closeness * 0.25);
    audio.setBed("rain", weather === "rain" ? 0.6 : 0);
    // It can be heard before it is here.
    const { forecast } = model;
    const approach = forecast && WEATHER[forecast.weather] === "sandstorm" ? Math.max(0, 1 - forecast.seconds / 25) * 0.4 : 0;
    audio.setBed("sandstorm", weather === "sandstorm" ? 0.7 : approach);
    audio.setBed("water", sampled ? Math.min(0.8, (water / sampled) * 1.8) * closeness : 0);
    audio.setBed("birds", sampled && !fighting && weather !== "rain" && weather !== "sandstorm" ? Math.min(0.7, 0.15 + (green / sampled) * 1.2) * closeness * (1 - model.night / 255) : 0);
    audio.setBed("market", market * 0.7 * closeness);
    audio.setBed("drum", fighting ? 0 : drum * 0.8 * closeness);
    audio.setBed("battle", Math.min(0.8, fighting / 40));
    audio.setBed("fire", fire * 0.8);
    if (!over) audio.setMood(moodFor(performance.now() - lastFight, enemies));
  };

  const stopEvents = model.onEvents(onEvents);
  const stopSpeech = directSpeech(audio.speaker, model);
  const timer = window.setInterval(listen, LISTEN_MS);
  return () => {
    over = true;
    stopEvents();
    stopSpeech();
    clearInterval(timer);
    audio.silenceBeds();
  };
}
