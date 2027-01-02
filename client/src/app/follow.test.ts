import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import type { CampaignMission } from "../network/online/messages";
import { SaveStore } from "../saves/store";
import { SettingsStore } from "../ui/settings";
import { followCampaign, followSettings } from "./follow";

/** What the server keeps for one account. */
class Shelf {
  missions = new Map<string, number | null>();
  stored: Record<string, unknown> | null = null;
  sent = 0;
  async campaign(): Promise<CampaignMission[]> { return [...this.missions].map(([mission, best_ticks]) => ({ mission, best_ticks })); }
  async saveMission({ mission, best_ticks }: CampaignMission): Promise<void> { this.sent++; this.missions.set(mission, best_ticks); }
  async settings(): Promise<Record<string, unknown> | null> { return this.stored; }
  async saveSettings(settings: Record<string, unknown>): Promise<void> { this.sent++; this.stored = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>; }
}
function memory(): Storage {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) } as Storage;
}

describe("progress that follows the account", () => {
  beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });

  it("joins the campaign of two devices, and then has nothing more to say", async () => {
    const [shelf, saves] = [new Shelf(), new SaveStore()];
    shelf.missions = new Map([["bread", 9000], ["stone", 4000], ["pass", null]]);
    for (const [mission, ticks] of [["dry-well", 3000], ["bread", 7000], ["stone", 5000]] as const) await saves.completeMission(mission, ticks);
    await followCampaign(shelf, saves);
    const joined = { "dry-well": 3000, bread: 7000, stone: 4000 };
    expect(Object.fromEntries(await saves.campaignProgress())).toEqual({ ...joined, pass: undefined });
    expect(Object.fromEntries(shelf.missions)).toEqual({ ...joined, pass: null });
    expect(shelf.sent).toBe(2);
    await followCampaign(shelf, saves);
    expect(shelf.sent).toBe(2);
  });

  it("brings settings to a new device, but leaves what belongs to its screen", async () => {
    const shelf = new Shelf();
    const [home, cafe] = [new SettingsStore(memory()), new SettingsStore(memory())];
    home.update({ palette: "olive", textScale: 1.4, quality: "low" });
    await followSettings(shelf, home, "amira");
    // Whoever sat here before chose something later, which is no reason to give it to Amira.
    cafe.update({ palette: "turquoise" });
    await followSettings(shelf, cafe, "amira");
    expect(cafe.value).toMatchObject({ palette: "olive", textScale: 1, quality: "auto" });
    expect(shelf.sent).toBe(1);
  });

  it("lets the newer choice win between a player's own devices, and remembers whose they are", async () => {
    const shelf = new Shelf();
    const disk = memory();
    const first = new SettingsStore(disk);
    first.update({ cameraSpeed: 1.5 });
    await followSettings(shelf, first, "amira");
    shelf.stored = { ...shelf.stored, cameraSpeed: 0.75, changed: first.changed + 5 };
    const later = new SettingsStore(disk);
    expect(later.owner).toBe("amira");
    await followSettings(shelf, later, "amira");
    expect(later.value.cameraSpeed).toBe(0.75);
    later.adopt({ cameraSpeed: 2 }, later.changed + 5, "amira");
    await followSettings(shelf, later, "amira");
    expect(shelf.stored).toMatchObject({ cameraSpeed: 2 });
  });
});
