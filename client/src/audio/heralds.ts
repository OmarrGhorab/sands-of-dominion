import { weatherKey } from "../game/weather";
import { PERSONALITIES } from "../generated/data";
import { Controller, Diplomacy, EventKind, NEUTRAL, Saying } from "../generated/interface";
import type { GameEvent, MatchModel, PlayerInfo } from "../input/model";
import { isNomad } from "../input/model";
import { SPEECH, type SpeechId } from "../localization/speech";
import type { Speaker } from "./speech";

/** What the narrator says when something happens to the player. */
const NEWS: Partial<Record<number, SpeechId>> = {
  [EventKind.underAttack]: "narrator.underAttack", [EventKind.wallBreached]: "narrator.wallBreached", [EventKind.fireStarted]: "narrator.fire", [EventKind.storageFull]: "narrator.storageFull",
  [EventKind.foodLow]: "narrator.foodLow", [EventKind.waterLow]: "narrator.waterLow", [EventKind.goldLow]: "narrator.goldLow", [EventKind.disease]: "narrator.disease", [EventKind.villagerLeft]: "narrator.villagerLeft",
  [EventKind.caravanArrived]: "narrator.caravan", [EventKind.villageCaptured]: "narrator.village", [EventKind.researchDone]: "narrator.research", [EventKind.diplomacyOffer]: "narrator.offer",
};
/** And what everybody hears. */
const TIDINGS: Partial<Record<number, SpeechId>> = { [EventKind.raid]: "narrator.raid", [EventKind.reckoning]: "narrator.reckoning", [EventKind.drought]: "narrator.drought" };
const GREETING_MS = 4500;
const LOOK_MS = 100;

const SAYINGS = Object.keys(Saying) as (keyof typeof Saying)[];

/** The line of a computer ruler. Nomads and people at other screens have none. Of several, `turn` picks one. */
function lineOf(player: PlayerInfo | undefined, line: keyof typeof Saying | "offer" | "fall" | "triumph", turn = 0): SpeechId | undefined {
  if (!player || player.controller !== Controller.computer || isNomad(player)) return undefined;
  const id = `${PERSONALITIES[player.personality]}.${line}`;
  const lines = [id, `${id}.1`, `${id}.2`].filter((one) => one in SPEECH) as SpeechId[];
  // Whoever has no words for what he remembers greets like a stranger.
  return lines[turn % lines.length] ?? (line !== "greet" && line.startsWith("greet") ? lineOf(player, "greet") : undefined);
}

export function newsOf(event: GameEvent, viewer: number, players: readonly PlayerInfo[]): SpeechId | undefined {
  const ruler = (id: number): PlayerInfo | undefined => players.find((player) => player.id === id);
  // In both, `a` is the other one: who broke the keep, and who sent the envoy.
  if (event.kind === EventKind.playerDefeated) return event.player === viewer ? lineOf(ruler(event.a), "triumph") : lineOf(ruler(event.player), "fall");
  // A claim nobody holds any more is no longer worth a word.
  if (event.kind === EventKind.claim) return event.player === NEUTRAL ? undefined : ruler(event.player)?.team === ruler(viewer)?.team ? "narrator.claimOurs" : "narrator.claim";
  if (event.kind === EventKind.weather) return event.b === 0 && weatherKey(event.a) === "drought" ? "narrator.drought" : undefined;
  if (TIDINGS[event.kind]) return TIDINGS[event.kind];
  if (event.player !== viewer) return undefined;
  if (event.kind === EventKind.saying) return lineOf(ruler(event.a), SAYINGS[event.b]!, event.tick);
  // Whoever begs for mercy does so in words of his own.
  if (event.kind === EventKind.diplomacyOffer && event.b === Diplomacy.begMercy && ruler(event.a)?.controller === Controller.computer) return undefined;
  return (event.kind === EventKind.diplomacyOffer && lineOf(ruler(event.a), "offer")) || NEWS[event.kind];
}

/**
 * Lets the narrator and the rulers speak about a match. Returns the function that stops them. The match is already running
 * while the world is still loading, so they wait until the player can see who speaks.
 */
export function directSpeech(speaker: Speaker, model: MatchModel, loading: () => boolean): () => void {
  let waiting: SpeechId[] | undefined = [];
  const say = (id: SpeechId | undefined): void => { if (id) { if (waiting) waiting.push(id); else speaker.announce(id); } };
  const curtain = setInterval(() => {
    if (loading()) return;
    clearInterval(curtain);
    const lines = waiting ?? [];
    waiting = undefined;
    lines.forEach(say);
  }, LOOK_MS);
  const stop = model.onEvents((events) => {
    if (model.spectating) return;
    // A ruler who is spared for the match gives thanks instead of mourning his realm.
    const thankful = new Set(events.filter(({ kind, b }) => kind === EventKind.saying && b === Saying.thanks).map(({ a }) => a));
    for (const event of events) if (event.kind !== EventKind.playerDefeated || !thankful.has(event.player)) say(newsOf(event, model.viewer, model.players()));
  });
  // One enemy among the rulers opens the match in person. Not again in a loaded one, and where they remember the engine
  // picks who speaks.
  const greeting = setTimeout(() => {
    if (model.spectating || model.seconds > 20 || model.players().some(({ memory }) => memory !== 0)) return;
    say(lineOf(model.players().find((player) => player.alive && model.relationTo(player.id) === "enemy"), "greet"));
  }, GREETING_MS);
  return () => {
    clearTimeout(greeting);
    clearInterval(curtain);
    stop();
    speaker.silence();
  };
}
