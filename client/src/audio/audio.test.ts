import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MISSIONS } from "../campaign/missions";
import { PERSONALITIES, UNITS } from "../generated/data";
import { Controller, Diplomacy, EventKind, NEUTRAL, ProjectileKind, Saying, WEATHER } from "../generated/interface";
import type { GameEvent, MatchModel, PlayerInfo } from "../input/model";
import { en } from "../localization/en";
import { SPEECH } from "../localization/speech";
import { HINTS } from "../ui/hud/hints";
import { moodFor, soundOf } from "./director";
import { directSpeech, newsOf } from "./heralds";
import { pickTrack, PROGRAMS } from "./music";
import { files, TAKES, type Recorded } from "./samples";
import { answers, Speaker, spokesman, voiceOf, type Mouth } from "./speech";
import { cries } from "./town";
import { admit, hear, MAX_SAME, MAX_VOICES, type Voice } from "./voices";

const voice = (name: string, priority: number, loudness: number, startedAt = 0): Voice => ({ name, priority, loudness, startedAt });

describe("the town", () => {
  const at = { x: 5, y: 6 };
  it("barks, and laughs only at play", () => {
    const town = [{ key: "woman", ...at }, { key: "child", ...at }, { key: "dog", ...at }, { key: "child", act: "cheer", ...at }];
    expect(cries(town, 250, false, () => 0)).toEqual([{ sound: "dog", ...at }, { sound: "children", ...at }]);
    expect(cries(town, 250, false, () => 0.9)).toEqual([]);
  });
  it("is silent at night, but for the dogs", () => {
    expect(cries([{ key: "rooster", ...at }, { key: "cow", ...at }, { key: "dog", ...at }], 250, true, () => 0)).toEqual([{ sound: "dog", ...at }]);
  });
  it("is no zoo, however many hens there are", () => {
    const hens = (count: number, chance: number) => cries(Array.from({ length: count }, () => ({ key: "hen", ...at })), 250, false, () => chance);
    expect(hens(40, 0).length).toBeLessThan(4);
    expect(hens(2, 0.002)).toHaveLength(2);
    expect(hens(40, 0.002)).toEqual([]);
  });
});

describe("voice limiting", () => {
  it("lets sounds in while there is room", () => expect(admit([voice("arrow", 1, 1)], voice("arrow", 1, 0.1))).toBe("free"));
  it("caps repeats of one sound, replacing the quietest", () => {
    const arrows = Array.from({ length: MAX_SAME }, (_, i) => voice("arrow", 1, 0.2 + i / 10));
    expect(admit(arrows, voice("arrow", 1, 0.5))).toBe(arrows[0]);
    expect(admit(arrows, voice("arrow", 1, 0.1))).toBe("skip");
    expect(admit(arrows, voice("bell", 1, 0.1))).toBe("free");
  });
  it("never drops an alarm for a footstep", () => {
    const full = Array.from({ length: MAX_VOICES }, (_, i) => voice(`alarm ${i}`, 9, 0.3));
    expect(admit(full, voice("step", 1, 1))).toBe("skip");
    expect(admit([...full.slice(1), voice("step", 1, 1)], voice("bell", 9, 0.1))).toMatchObject({ name: "step" });
  });
});
describe("hearing", () => {
  it("fades with distance and pans with direction", () => {
    expect(hear(0, 0, 1)).toEqual({ loudness: 1, pan: 0 });
    expect(hear(10, 10, 1).loudness).toBeLessThan(hear(5, 5, 1).loudness);
    expect(hear(10, -10, 1).pan).toBeLessThan(0);
    expect(hear(500, 0, 1).loudness).toBe(0);
  });
});
describe("music", () => {
  it("plays another piece each time, where there is one", () => {
    for (const luck of [0, 0.5, 0.999]) expect(pickTrack(["a", "b", "c"], "b", () => luck)).not.toBe("b");
    expect(pickTrack(["a"], "a", () => 0)).toBe("a");
  });
  it("follows the danger", () => expect([moodFor(0, 0), moodFor(60_000, 9), moodFor(60_000, 0)]).toEqual(["battle", "tension", "peace"]));
});

describe("who speaks", () => {
  const unit = (key: string): number => UNITS.findIndex((def) => def.key === key);
  const setup = () => {
    let now = 100_000;
    const played: string[] = [];
    const lengths: Record<string, number | undefined> = {};
    const mouth: Mouth = { play: (id) => { played.push(id); return Promise.resolve(id in lengths ? lengths[id] : 1000); }, hush: () => undefined, now: () => now, random: () => 0 };
    const pass = async (ms: number): Promise<void> => { now += ms; await vi.advanceTimersByTimeAsync(ms); };
    return { speaker: new Speaker(mouth), played, lengths, pass };
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("gives every unit a voice that can answer every order", () => {
    for (const kind of UNITS.keys()) for (const manner of ["select", "move", "attack"] as const) expect(answers(voiceOf(kind), manner).length).toBeGreaterThan(1);
  });
  it("lets the captain speak for a group, else the most common voice", () => {
    expect(spokesman([unit("archer"), unit("archer"), unit("swordsman")])).toBe("archer");
    expect(spokesman([unit("archer"), unit("archer"), unit("commander")])).toBe("captain");
    expect(spokesman([])).toBeUndefined();
  });
  it("answers an order right after the report, but not every click", async () => {
    const { speaker, played, pass } = setup();
    speaker.answer([unit("archer")], "select");
    speaker.answer([unit("archer")], "select");
    await pass(200);
    speaker.answer([unit("archer")], "move");
    await pass(200);
    speaker.answer([unit("archer")], "move");
    expect(played).toEqual(["archer.select.1", "archer.move.1"]);
    await pass(2000);
    speaker.answer([unit("archer")], "move");
    expect(played.at(-1)).toBe("archer.move.2");
  });
  it("lets news wait for a story, soldiers be silent, and old news be forgotten", async () => {
    const { speaker, played, lengths, pass } = setup();
    lengths["hint.wood"] = 5000;
    speaker.tell("hint.wood");
    await pass(100);
    expect(speaker.saying.value).toBe("hint.wood");
    speaker.announce("narrator.fire");
    speaker.announce("narrator.fire");
    speaker.answer([unit("archer")], "move");
    await pass(5000);
    expect(played).toEqual(["hint.wood", "narrator.fire"]);
    await pass(1100);
    expect(speaker.saying.value).toBeUndefined();
    speaker.announce("narrator.fire");
    expect(played).toHaveLength(2);
    lengths["hint.food"] = 20_000;
    speaker.tell("hint.food");
    speaker.announce("narrator.foodLow");
    await pass(21_000);
    expect(played).not.toContain("narrator.foodLow");
  });
  it("keeps the caption of a ruler for as long as it takes to read when there is no sound", async () => {
    const { speaker, lengths, pass } = setup();
    lengths["falcon.greet"] = undefined;
    speaker.announce("falcon.greet");
    await pass(3000);
    expect(speaker.saying.value).toBe("falcon.greet");
    await pass(4000);
    expect(speaker.saying.value).toBeUndefined();
  });
});

describe("what is said about a match", () => {
  const ruler = (id: number, key: string, controller: number = Controller.computer): PlayerInfo => ({ id, team: id, controller, personality: PERSONALITIES.indexOf(key as never) }) as PlayerInfo;
  const players = [ruler(0, "falcon", Controller.human), ruler(1, "scorpion"), ruler(2, "raiders"), ruler(3, "falcon", Controller.human)];
  const event = (kind: number, player: number, a = 0): GameEvent => ({ tick: 0, kind, player, a, b: 0, x: 0, y: 0 });
  it("tells the player their own news and nobody else's", () => {
    expect(newsOf(event(EventKind.underAttack, 0), 0, players)).toBe("narrator.underAttack");
    expect(newsOf(event(EventKind.underAttack, 1), 0, players)).toBeUndefined();
    expect(newsOf(event(EventKind.raid, 1), 0, players)).toBe("narrator.raid");
    expect(newsOf(event(EventKind.claim, 1), 0, players)).toBe("narrator.claim");
    expect(newsOf(event(EventKind.claim, 0), 0, players)).toBe("narrator.claimOurs");
    expect(newsOf(event(EventKind.claim, NEUTRAL), 0, players)).toBeUndefined();
  });
  it("speaks of a drought when it is here", () => {
    const drought = WEATHER.indexOf("drought");
    expect(newsOf(event(EventKind.weather, NEUTRAL, drought), 0, players)).toBe("narrator.drought");
    expect(newsOf({ ...event(EventKind.weather, NEUTRAL, drought), b: 1200 }, 0, players)).toBeUndefined();
    expect(newsOf(event(EventKind.weather, NEUTRAL, WEATHER.indexOf("clear")), 0, players)).toBeUndefined();
  });
  it("gives rulers the word, but not nomads or people", () => {
    expect(newsOf(event(EventKind.playerDefeated, 1, 0), 0, players)).toBe("scorpion.fall");
    expect(newsOf(event(EventKind.playerDefeated, 0, 1), 0, players)).toBe("scorpion.triumph");
    expect(newsOf(event(EventKind.playerDefeated, 2, 0), 0, players)).toBeUndefined();
    expect(newsOf(event(EventKind.playerDefeated, 3, 0), 0, players)).toBeUndefined();
    expect(newsOf(event(EventKind.diplomacyOffer, 0, 1), 0, players)).toBe("scorpion.offer");
    expect(newsOf(event(EventKind.diplomacyOffer, 0, 3), 0, players)).toBe("narrator.offer");
  });
  it("lets rulers say what they remember, each in words of their own", () => {
    const said = (a: number, b: number, tick = 0): string | undefined => newsOf({ ...event(EventKind.saying, 0, a), b, tick }, 0, players);
    expect(said(1, Saying.greetRefused)).toBe("scorpion.greetRefused");
    expect([said(1, Saying.taunt, 0), said(1, Saying.taunt, 1)]).toEqual(["scorpion.taunt.1", "scorpion.taunt.2"]);
    // The Scorpion doesn't announce an attack, and nomads have nothing to say.
    expect([said(1, Saying.march), said(2, Saying.taunt)]).toEqual([undefined, undefined]);
    expect(newsOf({ ...event(EventKind.saying, 0, 1), b: Saying.greetDeceived }, 0, [players[0]!, ruler(1, "architect")])).toBe("architect.greet");
  });
  it("keeps quiet until the player can see the world", async () => {
    vi.useFakeTimers();
    const said: string[] = [];
    let loading = true;
    let tell: (events: readonly GameEvent[]) => void = () => undefined;
    const model = { spectating: false, viewer: 0, seconds: 30, players: () => players, onEvents: (listener: typeof tell) => { tell = listener; return () => undefined; } } as unknown as MatchModel;
    const stop = directSpeech({ announce: (id: string) => said.push(id), silence: () => undefined } as unknown as Speaker, model, () => loading);
    tell([{ ...event(EventKind.saying, 0, 1), b: Saying.greetCrushed }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(said).toEqual([]);
    loading = false;
    await vi.advanceTimersByTimeAsync(200);
    expect(said).toEqual(["scorpion.greetCrushed"]);
    // What loads later, with a new building, silences nobody.
    loading = true;
    tell([event(EventKind.underAttack, 0)]);
    expect(said).toEqual(["scorpion.greetCrushed", "narrator.underAttack"]);
    stop();
    vi.useRealTimers();
  });
  it("leaves a plea for mercy to the one who begs", () => {
    const plea = (a: number): string | undefined => newsOf({ ...event(EventKind.diplomacyOffer, 0, a), b: Diplomacy.begMercy }, 0, players);
    expect([plea(1), plea(3)]).toEqual([undefined, "narrator.offer"]);
  });
  it("has words for every ruler and everything the rules let them say", () => {
    const silent = new Set(["scorpion.march", "falcon.greetDeceived", "architect.greetDeceived", "iron_regent.greetDeceived"]);
    const honorable = new Set(["falcon", "architect", "iron_regent"]);
    const missing = PERSONALITIES.filter((key) => key !== "raiders").flatMap((key) => (Object.keys(Saying) as (keyof typeof Saying)[])
      .filter((saying) => saying !== "none" && saying !== (honorable.has(key) ? "betray" : "warn")).map((saying) => `${key}.${saying}`).filter((id) => !silent.has(id) && !(id in SPEECH) && !(`${id}.1` in SPEECH)));
    expect(missing).toEqual([]);
  });
});

describe("the sound of an event", () => {
  const event = (kind: number, a: number): GameEvent => ({ tick: 0, kind, player: 0, a, b: 0, x: 0, y: 0 });
  it("tells a boulder from a blow by hand", () => {
    expect(soundOf(event(EventKind.impact, ProjectileKind.boulder))).toBe("boulder");
    expect(soundOf(event(EventKind.impact, 1))).toBe("pick");
    expect(soundOf(event(EventKind.impact, 0))).toBe("collapse");
  });
  it("lets people cry out, but not engines", () => {
    expect(soundOf(event(EventKind.unitDied, UNITS.findIndex((def) => def.key === "archer")))).toBe("cry");
    expect(soundOf(event(EventKind.unitDied, UNITS.findIndex((def) => def.key === "catapult")))).toBeUndefined();
  });
});

describe("recordings", () => {
  const folder = (name: string): string => fileURLToPath(new URL(`../../public/${name}/`, import.meta.url));
  const recorded = JSON.parse(readFileSync(new URL("../../../studio/voices/recorded.json", import.meta.url), "utf8")) as Record<string, string>;
  const script: Record<string, string> = {
    ...Object.fromEntries(Object.entries(SPEECH).map(([id, { en: text }]) => [id, text])),
    ...Object.fromEntries(HINTS.map(({ key }) => [key, en[key]])),
    ...Object.fromEntries(MISSIONS.map(({ id, briefing }) => [`briefing.${id}`, briefing.en.replaceAll("\n", " ")])),
  };
  it("has every line as it is written now. If this fails, record it anew with studio/voices/record.py", () => {
    expect(recorded).toEqual(script);
    expect(readdirSync(folder("voices")).sort()).toEqual(Object.keys(script).map((id) => `${id}.mp3`).sort());
  });
  it("has every take of every sound and every piece of music", () => {
    expect(readdirSync(folder("sounds")).map((file) => `/sounds/${file}`).sort()).toEqual((Object.keys(TAKES) as Recorded[]).flatMap(files).sort());
    expect(readdirSync(folder("music")).sort()).toEqual(Object.values(PROGRAMS).flatMap(({ tracks }) => tracks.map((track) => `${track}.mp3`)).sort());
  });
  it("captions every line in Arabic letters", () => expect(Object.values(SPEECH).filter(({ ar }) => !/[\u0600-\u06ff]/.test(ar) || /[a-z]/i.test(ar))).toEqual([]));
});
