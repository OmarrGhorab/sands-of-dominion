/** A sounding voice, as far as the limiter cares. */
export interface Voice { name: string; priority: number; loudness: number; startedAt: number }

export const MAX_VOICES = 32;
export const MAX_SAME = 5;

/**
 * Decides whether a new sound may play. Returns the voice to stop for it, `"free"` when there is room, or `"skip"`
 * when everything already sounding matters more.
 */
export function admit<V extends Voice>(voices: readonly V[], next: Pick<Voice, "name" | "priority" | "loudness">): V | "free" | "skip" {
  const same = voices.filter((voice) => voice.name === next.name);
  const rivals = same.length >= MAX_SAME ? same : voices.length >= MAX_VOICES ? voices : undefined;
  if (!rivals) return "free";
  const weakest = rivals.reduce((low, voice) => (voice.priority - low.priority || voice.loudness - low.loudness || voice.startedAt - low.startedAt) < 0 ? voice : low);
  const wins = next.priority > weakest.priority || (next.priority === weakest.priority && next.loudness >= weakest.loudness);
  return wins ? weakest : "skip";
}

/** Loudness and stereo position of a point heard from the camera. `across` is the distance to the right on screen, in tiles. */
export function hear(distance: number, across: number, zoom: number): { loudness: number; pan: number } {
  const reach = 26 / Math.sqrt(Math.max(0.25, zoom));
  const loudness = distance >= reach * 2.2 ? 0 : 1 / (1 + (distance / (reach * 0.45)) ** 2) * (1 - distance / (reach * 2.2));
  return { loudness, pan: Math.max(-0.85, Math.min(0.85, across / reach)) };
}
