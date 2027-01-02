import { weatherKey } from "../game/weather";
import { PERSONALITIES } from "../generated/data";
import { Controller, EventKind, NEUTRAL } from "../generated/interface";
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

/** The line of a computer ruler. Nomads and people at other screens have none. */
function lineOf(player: PlayerInfo | undefined, line: "greet" | "offer" | "fall" | "triumph"): SpeechId | undefined {
  if (!player || player.controller !== Controller.computer || isNomad(player)) return undefined;
  const id = `${PERSONALITIES[player.personality]}.${line}`;
  return id in SPEECH ? (id as SpeechId) : undefined;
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
  return (event.kind === EventKind.diplomacyOffer && lineOf(ruler(event.a), "offer")) || NEWS[event.kind];
}

/** Lets the narrator and the rulers speak about a match. Returns the function that stops them. */
export function directSpeech(speaker: Speaker, model: MatchModel): () => void {
  const stop = model.onEvents((events) => {
    if (model.spectating) return;
    // A garrison has no ruler who could speak.
    const players = model.challenge ? [] : model.players();
    for (const event of events) { const id = newsOf(event, model.viewer, players); if (id) speaker.announce(id); }
  });
  // One enemy among the rulers opens the match in person. Not again in a loaded one.
  const greeting = setTimeout(() => {
    if (model.spectating || model.challenge || model.seconds > 20) return;
    const id = lineOf(model.players().find((player) => player.alive && model.relationTo(player.id) === "enemy"), "greet");
    if (id) speaker.announce(id);
  }, GREETING_MS);
  return () => {
    clearTimeout(greeting);
    stop();
    speaker.silence();
  };
}
