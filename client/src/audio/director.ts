import type { CameraRig } from "../game/contract";
import { BUILDINGS, UNITS } from "../generated/data";
import { Anim, EventKind, Terrain, UNITS_PER_TILE } from "../generated/interface";
import { tileOf, type GameEvent, type MatchModel } from "../input/model";
import type { AudioEngine } from "./engine";
import type { Mood } from "./music";
import type { Sound } from "./synth";

const EVENT_SOUNDS: Partial<Record<number, Sound>> = {
  [EventKind.buildingPlaced]: "place", [EventKind.buildingCompleted]: "complete", [EventKind.buildingDestroyed]: "collapse", [EventKind.wallBreached]: "collapse",
  [EventKind.fireStarted]: "ignite", [EventKind.impact]: "boulder",
};
const CALM_AFTER = 18_000;
const HEARING = 22;

/** How dangerous the moment is, from when fighting was last seen and whether enemies are in sight. */
export function moodFor(sinceFight: number, enemiesNear: number): Mood {
  if (sinceFight < CALM_AFTER) return "battle";
  return enemiesNear > 3 ? "tension" : "peace";
}

/** Listens to the match and decides what the camera would hear. Returns the function that stops it. */
export function directAudio(audio: AudioEngine, model: MatchModel, camera: CameraRig): () => void {
  let lastFight = -CALM_AFTER;
  let over = false;

  const onEvents = (events: readonly GameEvent[]): void => {
    for (const event of events) {
      const sound = EVENT_SOUNDS[event.kind];
      if (sound) audio.playAt(sound, event.x / UNITS_PER_TILE, event.y / UNITS_PER_TILE);
      if ((event.kind === EventKind.underAttack || event.kind === EventKind.wallBreached) && event.player === model.viewer) lastFight = performance.now();
    }
  };

  const listen = (): void => {
    audio.listener = { x: camera.x / UNITS_PER_TILE, y: camera.y / UNITS_PER_TILE, zoom: camera.zoom, rotation: camera.rotation };
    const { x, y } = audio.listener;
    const near = (px: number, py: number): boolean => Math.abs(px - x) < HEARING && Math.abs(py - y) < HEARING;

    let fighting = 0;
    let enemies = 0;
    for (const unit of model.units(() => true)) {
      const ux = unit.x / UNITS_PER_TILE;
      const uy = unit.y / UNITS_PER_TILE;
      const def = UNITS[unit.kind]!;
      if (def.class !== "civilian" && model.relationTo(unit.owner) === "enemy") enemies++;
      if (!near(ux, uy)) continue;
      if (unit.anim === Anim.attack) {
        fighting++;
        if (Math.random() < 0.05) audio.playAt(Math.random() < 0.7 ? "swordClash" : "shieldHit", ux, uy);
      } else if (unit.anim === Anim.shoot) {
        fighting++;
        if (Math.random() < 0.08) audio.playAt(def.class === "siege" ? "catapult" : "arrow", ux, uy);
      } else if (unit.anim === Anim.walk && def.class === "cavalry" && Math.random() < 0.02) audio.playAt("hooves", ux, uy);
      else if ((unit.anim === Anim.work || unit.anim === Anim.repair) && Math.random() < 0.015) audio.playAt("chop", ux, uy);
    }
    if (fighting > 2) lastFight = performance.now();

    let market = 0;
    let fire = 0;
    for (const building of model.buildings(() => true)) {
      if (!near(building.x, building.y)) continue;
      const { key } = BUILDINGS[building.kind]!;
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
    audio.setBed("wind", 0.55 - closeness * 0.25);
    audio.setBed("water", sampled ? Math.min(0.8, (water / sampled) * 1.8) * closeness : 0);
    audio.setBed("birds", sampled && !fighting ? Math.min(0.7, 0.15 + (green / sampled) * 1.2) * closeness : 0);
    audio.setBed("market", market * 0.7 * closeness);
    audio.setBed("battle", Math.min(0.8, fighting / 40));
    audio.setBed("fire", fire * 0.8);
    if (!over) audio.setMood(moodFor(performance.now() - lastFight, enemies));
  };

  const stopEvents = model.onEvents(onEvents);
  const timer = window.setInterval(listen, 250);
  return () => {
    over = true;
    stopEvents();
    clearInterval(timer);
    audio.silenceBeds();
  };
}
