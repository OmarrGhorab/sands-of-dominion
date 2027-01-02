import { describe, expect, it } from "vitest";
import { DIFFICULTIES, PERSONALITIES } from "../generated/data";
import { defaultSetup } from "../ui/screens/skirmish";
import { featsOf } from "./feats";

describe("feats", () => {
  const lord = (personality: string, difficulty: string, team: number) => ({ personality: PERSONALITIES.indexOf(personality as never), difficulty: DIFFICULTIES.indexOf(difficulty as never), team });
  const against = (...opponents: ReturnType<typeof lord>[]) => featsOf({ ...defaultSetup(), opponents });

  it("tells a skirmish from survival, and a legend from others", () => {
    expect(against(lord("falcon", "hard", 1))).toEqual(["skirmish"]);
    expect(against(lord("falcon", "beginner", 1), lord("scorpion", "legendary", 2))).toEqual(["skirmish", "legend"]);
    expect(against(lord("raiders", "normal", 1))).toEqual(["survival"]);
  });
  it("does not count a legend on one's own side, or a match without rivals", () => {
    expect(against(lord("falcon", "easy", 1), lord("scorpion", "legendary", 0))).toEqual(["skirmish"]);
    expect(against(lord("scorpion", "legendary", 0))).toEqual([]);
    expect(against()).toEqual([]);
  });
});
