/**
 * How many takes there are of every sound of the world, each in `public/sounds/<name>-<take>.mp3`. `studio/sounds` makes
 * them; `audio.test.ts` checks this list against the folder.
 */
export const TAKES = {
  bell: 1, horn: 2, hammer: 5, chop: 5, pick: 5, arrow: 6, arrowHit: 5, swordClash: 7, shieldHit: 5, cry: 6, catapult: 3, boulder: 3, collapse: 2, ignite: 2, hooves: 4, march: 3, neigh: 3, camel: 2, gate: 1, cheer: 1,
  lion: 3, dog: 4, sheep: 4, hen: 4, rooster: 2, cow: 2, donkey: 2, crow: 4, wings: 2, children: 5,
  // Beds, looped under the scene.
  wind: 1, sandstorm: 1, rain: 1, water: 1, market: 1, birds: 1, battle: 1, fire: 1, drum: 1,
} as const;

export type Recorded = keyof typeof TAKES;
export const BEDS = ["wind", "sandstorm", "rain", "water", "market", "birds", "battle", "fire", "drum"] as const satisfies readonly Recorded[];
export type Bed = (typeof BEDS)[number];
export const isBed = (name: string): name is Bed => (BEDS as readonly string[]).includes(name);
export const isRecorded = (name: string): name is Recorded => name in TAKES;
export const files = (name: Recorded): string[] => Array.from({ length: TAKES[name] }, (_, take) => `/sounds/${name}-${take + 1}.mp3`);

/** Blends the end of a bed into its start so that the loop has no seam, whatever the file format adds at its ends. */
export function loopable(buffer: AudioBuffer, fade: number): AudioBuffer {
  const samples = Math.floor(fade * buffer.sampleRate);
  const length = buffer.length - samples;
  const looped = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const from = buffer.getChannelData(channel);
    const to = looped.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const mix = i < samples ? i / samples : 1;
      to[i] = from[i]! * Math.sqrt(mix) + (i < samples ? from[length + i]! * Math.sqrt(1 - mix) : 0);
    }
  }
  return looped;
}
