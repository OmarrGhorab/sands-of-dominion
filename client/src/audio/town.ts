import type { Bystander } from "../game/contract";
import type { Recorded } from "./samples";

/** What townspeople and animals let hear, about how often in a minute each, and for some only while they do one thing. */
const CUES: Partial<Record<string, { sound: Recorded; often: number; act?: string }>> = {
  dog: { sound: "dog", often: 2.5 }, hen: { sound: "hen", often: 3 }, rooster: { sound: "rooster", often: 1.5 }, cow: { sound: "cow", often: 1.2 },
  sheep: { sound: "sheep", often: 1.5 }, goat: { sound: "sheep", often: 1.5 }, donkey: { sound: "donkey", often: 0.7 }, camel: { sound: "camel", often: 0.6 },
  crow: { sound: "crow", often: 5 }, dove: { sound: "wings", often: 3, act: "fly" }, child: { sound: "children", often: 30, act: "cheer" },
};
/** However many there are, a town is no zoo: more than three of a kind make no more noise than three, and two sounds begin at once at most. */
const ENOUGH = 3;
const MOST = 2;

/** Who makes a sound in these `ms`, and which. In the dark only the dogs are awake. */
export function cries(town: readonly Bystander[], ms: number, dark = false, random: () => number = Math.random): { sound: Recorded; x: number; y: number }[] {
  const heard: { sound: Recorded; x: number; y: number }[] = [];
  const crowd = new Map<string, number>();
  for (const { key } of town) crowd.set(key, (crowd.get(key) ?? 0) + 1);
  for (const { key, act, x, y } of town) {
    const cue = CUES[key];
    if (cue && (!dark || key === "dog") && (!cue.act || cue.act === act) && random() < ((cue.often * ms) / 60_000) * Math.min(1, ENOUGH / crowd.get(key)!)) heard.push({ sound: cue.sound, x, y });
    if (heard.length === MOST) break;
  }
  return heard;
}
