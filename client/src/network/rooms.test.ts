import { expect, it } from "vitest";
import type { RoomPlayer, RoomSeat } from "./contract";
import { waitsFor } from "./rooms";

const person = (id: string, ready = true): RoomPlayer => ({ id, name: id, look: { banner: 0, title: "" }, rating: 1500, latency: 20, ready });
const waits = (...seatList: Omit<RoomSeat, "seat" | "team">[]): string | undefined => waitsFor({ seatList: seatList.map((seat, i) => ({ seat: i, team: i, ...seat })) });
const lord = { computer: { personality: 0, difficulty: 2 } };

it("a room waits for a second side, for both rulers of a shared castle, and for everybody to be ready", () => {
  expect(waits({ player: person("a") }, {})).toBe("players");
  expect(waits({ player: person("a"), shared: { office: "general" } }, lord)).toBe("partner");
  expect(waits({ player: person("a"), shared: { office: "general", partner: person("b", false) } }, lord)).toBe("ready");
  expect(waits({ player: person("a"), shared: { office: "general", partner: person("b") } }, lord)).toBeUndefined();
});
