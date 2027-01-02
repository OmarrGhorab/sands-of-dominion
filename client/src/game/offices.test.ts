import { describe, expect, it } from "vitest";
import { BUILDINGS, type BuildingKey } from "../generated/data";
import { Command } from "../generated/interface";
import type { MatchPlayer } from "../network/online/messages";
import { officeOf, sharedBy } from "./offices";

const kind = (key: BuildingKey): number => BUILDINGS.findIndex((def) => def.key === key);

describe("offices of a shared castle", () => {
  it("gives soldiers to the general and money to the vizier", () => {
    for (const command of [Command.move, Command.recruit, Command.toggleGate, Command.pourOil]) expect(officeOf(command)).toBe("general");
    for (const command of [Command.setTax, Command.setRation, Command.trade, Command.diplomacy]) expect(officeOf(command)).toBe("vizier");
    expect(officeOf(Command.surrender)).toBeUndefined();
  });
  it("lets the building decide who builds and runs it", () => {
    for (const command of [Command.build, Command.demolish, Command.setPaused]) {
      expect(officeOf(command, kind("wheat_farm"))).toBe("vizier");
      expect(officeOf(command, kind("barracks"))).toBe("general");
    }
  });
  it("shows each of the two the other one", () => {
    const look = { banner: 0, title: "" }, salma = { id: "a", name: "Salma", look }, tariq = { id: "b", name: "Tariq", look };
    const castle: MatchPlayer = { slot: 0, user: "a", name: "Salma", look, partner: tariq, office: "general", team: 0, color: 0, personality: 0, difficulty: 0 };
    expect(sharedBy(castle, "a")).toEqual({ office: "general", partner: tariq });
    expect(sharedBy(castle, "b")).toEqual({ office: "vizier", partner: salma });
    expect(sharedBy(castle, "c")).toBeUndefined();
    expect(sharedBy({ ...castle, partner: null }, "a")).toBeUndefined();
  });
});
