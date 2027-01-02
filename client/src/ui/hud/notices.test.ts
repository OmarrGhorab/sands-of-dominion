import { afterEach, expect, test, vi } from "vitest";
import { signal } from "@preact/signals";
import type { AudioEngine } from "../../audio/engine";
import { BUILDINGS } from "../../generated/data";
import { EventKind, Reject } from "../../generated/interface";
import type { GameEvent, MatchModel } from "../../input/model";
import { Localization } from "../../localization";
import { Notices, rejectKey } from "./notices";

vi.stubGlobal("window", globalThis);
let notices: Notices | undefined;
afterEach(() => notices?.dispose());

/** What player 0 reads about something that belongs to `player`. */
function told(kind: number, player: number, a = 0): { title: string; tone: string }[] {
  const text = new Localization(signal("en"));
  notices?.dispose();
  notices = new Notices({ viewer: 0, spectating: false, players: () => [], onEvents: () => () => undefined } as unknown as MatchModel, text, { play: () => undefined } as unknown as AudioEngine, () => "");
  notices.receive({ tick: 0, kind, player, a, b: 0, x: 1, y: 1 } satisfies GameEvent);
  return notices.list.peek().map(({ title, tone }) => ({ title: title(), tone }));
}

test("a tunnel and a trap are good news for one side and bad for the other", () => {
  const spikes = BUILDINGS.findIndex((def) => def.key === "spikes");
  expect(told(EventKind.tunnelCollapsed, 0)).toEqual([{ title: "The ground gives way under their walls", tone: "good" }]);
  expect(told(EventKind.tunnelCollapsed, 1)).toEqual([{ title: "The ground gives way under your walls!", tone: "danger" }]);
  expect(told(EventKind.tunnelLost, 1)).toEqual([{ title: "You have stopped an enemy tunnel", tone: "good" }]);
  expect(told(EventKind.trapSprung, 0, spikes)[0]!.tone).toBe("good");
  expect(told(EventKind.trapSprung, 1, spikes)[0]!.tone).toBe("danger");
});

test("news about others stay with them, unless the engine told them to this side", () => {
  expect(told(EventKind.tunnelHeard, 1)).toHaveLength(1);
  expect(told(EventKind.underAttack, 1)).toEqual([]);
});

test("every refusal has its own words", () => {
  const keys = Object.values(Reject).map((reason) => rejectKey(reason));
  expect(new Set(keys).size).toBe(keys.length);
});
