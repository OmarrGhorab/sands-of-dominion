import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { pack, readDetails, SaveError, unpack, type SaveDetails } from "./envelope";
import { AUTO_SLOTS, SaveStore } from "./store";

const details = (name: string, savedAt = 1): SaveDetails => ({ name, savedAt, gameVersion: "0.1.0", simulation: 2, map: 1, size: 128, seed: "42", tick: 900, day: 3, season: 0, preview: "" });
const world = Uint8Array.from({ length: 5000 }, (_, i) => i % 7);
const reason = async (work: Promise<unknown>): Promise<string> => work.then(() => "accepted", (error: unknown) => (error instanceof SaveError ? error.reason : String(error)));

describe("save files", () => {
  it("returns the same world, smaller, with readable details", async () => {
    const file = await pack(details("قلعة"), world);
    expect(file.length).toBeLessThan(world.length);
    expect(readDetails(file)).toEqual(details("قلعة"));
    expect(await unpack(file)).toEqual(world);
  });
  it("refuses other files, damage anywhere in the world, and newer formats", async () => {
    const file = await pack(details("a"), world);
    const change = (at: number, value: number): Uint8Array<ArrayBuffer> => { const copy = file.slice(); copy[at] = value; return copy; };
    expect(await reason(unpack(new TextEncoder().encode("{}")))).toBe("not_a_save");
    expect(await reason(unpack(change(file.length - 9, file[file.length - 9]! ^ 1)))).toBe("damaged");
    expect(await reason(unpack(file.slice(0, 40)))).toBe("damaged");
    expect(await reason(unpack(change(4, 9)))).toBe("newer_version");
  });
});

describe("save store", () => {
  beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
  it("saves, lists newest first, renames, exports and removes", async () => {
    const store = new SaveStore();
    const old = await store.save(details("old", 1), world);
    const fresh = await store.save(details("new", 2), world);
    expect((await store.list()).map((entry) => entry.name)).toEqual(["new", "old"]);
    await store.rename(old.id, "renamed");
    expect(readDetails(await store.export(old.id)).name).toBe("renamed");
    expect(await store.load(old.id)).toEqual(world);
    await store.remove(fresh.id);
    expect((await store.list()).map((entry) => entry.id)).toEqual([old.id]);
  });
  it("keeps one quick save and the last three automatic ones", async () => {
    const store = new SaveStore();
    for (let i = 1; i <= AUTO_SLOTS + 2; i++) await store.save(details(`auto ${i}`, i), world, "auto");
    await store.save(details("quick 1", 10), world, "quick");
    await store.save(details("quick 2", 11), world, "quick");
    expect((await store.list()).map((entry) => entry.name)).toEqual(["quick 2", "auto 5", "auto 4", "auto 3"]);
  });
  it("imports an exported file and refuses a damaged one without storing it", async () => {
    const store = new SaveStore();
    const file = await pack(details("shared"), world);
    await store.import(file);
    const broken = file.slice();
    broken[broken.length - 3]! ^= 255;
    expect(await reason(store.import(broken))).toBe("damaged");
    expect(await store.list()).toHaveLength(1);
  });
  it("remembers finished missions and the best time", async () => {
    await new SaveStore().completeMission("first");
    for (const ticks of [9000, 7000, 8000]) await new SaveStore().completeMission("second", ticks);
    await new SaveStore().completeMission("second");
    expect([...(await new SaveStore().campaignProgress())]).toEqual([["first", undefined], ["second", 7000]]);
  });
  it("keeps what a browser saved before there was a war, and then the war as well", async () => {
    // What version 1 of the store looked like.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("sands-of-dominion", 1);
      request.onupgradeneeded = () => {
        for (const name of ["entries", "files"]) request.result.createObjectStore(name, { keyPath: "id" });
        request.result.createObjectStore("campaign").put({ ticks: 700 }, "well");
      };
      request.onsuccess = () => { request.result.close(); resolve(); };
      request.onerror = () => reject(request.error);
    });
    const store = new SaveStore();
    expect(await store.campaignProgress()).toEqual(new Map([["well", 700]]));
    expect(await store.war()).toBeUndefined();
    await store.keepWar("a", world.slice(0, 9));
    await store.keepWar("b", world.slice(0, 5));
    expect(await new SaveStore().war()).toEqual({ id: "b", bytes: world.slice(0, 5) });
  });
});
