import { describe, expect, it } from "vitest";
import { moodFor } from "./director";
import { MODES, nextDegree, pitch, STYLES } from "./music";
import { admit, hear, MAX_SAME, MAX_VOICES, type Voice } from "./voices";

const voice = (name: string, priority: number, loudness: number, startedAt = 0): Voice => ({ name, priority, loudness, startedAt });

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
  it("plays octaves in tune and the neutral third of Rast", () => {
    expect(pitch("rast", 100, MODES.rast.length)).toBeCloseTo(200);
    expect(pitch("rast", 100, -MODES.rast.length)).toBeCloseTo(50);
    expect(1200 * Math.log2(pitch("rast", 100, 2) / 100)).toBeCloseTo(350);
  });
  it("writes sixteen steps of drums for every mood", () => expect(Object.values(STYLES).filter((style) => style.drums.length !== 16)).toEqual([]));
  it("keeps the melody in range for any luck", () => {
    for (const luck of [0, 0.5, 0.999]) { let degree = 0; for (let i = 1; i < 200; i++) degree = nextDegree(degree, i % 16, () => luck); expect(Math.abs(degree)).toBeLessThanOrEqual(10); }
  });
  it("follows the danger", () => expect([moodFor(0, 0), moodFor(60_000, 9), moodFor(60_000, 0)]).toEqual(["battle", "tension", "peace"]));
});
