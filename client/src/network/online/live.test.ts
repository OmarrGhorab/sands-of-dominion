/** Plays against a real server: `server/scripts/client-test.sh` starts one and sets its address. */
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Command, Reject, ViewHeaderRecord } from "../../generated/interface";
import { BANNERS, MISSIONS } from "../../generated/progression";
import type { GameLink } from "../../game/contract";
import type { View } from "../../game/view";
import { OnlineError } from "../contract";
import { Online } from "./online";

const server = process.env.SOD_SERVER;

async function until<T>(what: string, test: () => T | undefined | false | Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const value = await test();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Waited in vain: ${what}`);
}

const sockets: WebSocket[] = [];
class Recorded extends WebSocket {
  constructor(url: string) { super(url); sockets.push(this); }
}

let counter = 0;
async function player(): Promise<{ online: Online; links: GameLink[]; views: View[] }> {
  const online = new Online(server!);
  const links: GameLink[] = [];
  const views: View[] = [];
  online.onMatch((link) => { links.push(link); link.onView((view) => views.push(view)); });
  await online.playAsGuest(`Live${Date.now() % 100000}${counter++}`);
  onTestFinished(() => online.signOut().catch(() => undefined));
  return { online, links, views };
}

const settings = { name: "Live test", mode: "duel", map: 0, size: 128, seats: 2, isPrivate: true, startGoods: 100, reckoning: false, land: false, riches: true, mechanics: 0, spectators: true } as const;

describe.runIf(server)("against a running server", { timeout: 30_000 }, () => {
  beforeEach(() => { sockets.length = 0; vi.stubGlobal("WebSocket", Recorded); });

  it("registers, signs in and explains a refusal", async () => {
    const online = new Online(server!);
    const name = `Reg${Date.now() % 1e9}`;
    await online.register(name, "a long password 1");
    expect(online.account.value).toMatchObject({ name, guest: false, portrait: 0, look: { banner: 0, title: "" }, experience: 0 });
    await online.signOut();
    expect(online.connection.value).toBe("offline");
    await expect(online.signIn(name, "something else 1")).rejects.toMatchObject({ code: "wrong_password" });
    await expect(online.register(name, "a long password 1")).rejects.toMatchObject({ code: "name_taken" });
    await online.signIn(name, "a long password 1");

    await online.signOut();
  });

  it("looks after an account until it is deleted", async () => {
    const { online } = await player();
    const id = online.account.value!.id;
    expect(await online.google()).toBeUndefined();
    const name = `Own${Date.now() % 1e9}`;
    await online.register(name, "a long password 1");
    expect(online.account.value).toMatchObject({ id, name, guest: false, password: true });
    await online.rename(`${name} II`);
    expect(online.account.value!.name).toBe(`${name} II`);

    const elsewhere = new Online(server!);
    await elsewhere.signIn(`${name} II`, "a long password 1");
    expect((await online.devices()).filter(({ current }) => current)).toHaveLength(1);
    await expect(online.changePassword("not this one", "a longer password 2")).rejects.toMatchObject({ code: "wrong_password" });
    await online.changePassword("a long password 1", "a longer password 2");
    expect(await online.devices()).toHaveLength(1);

    const save = crypto.getRandomValues(new Uint8Array(5000));
    const details = { name: "Siege", savedAt: 1, gameVersion: "0.1.0", simulation: 1, map: 0, size: 128, seed: "1", tick: 20, day: 3, season: 0, preview: "" };
    await online.keepSave(save, details);
    await online.keepSave(save, details);
    const [kept, ...more] = await online.cloudSaves();
    expect([kept!.details, more]).toEqual([details, []]);
    expect(await online.fetchSave(kept!.slot)).toEqual(save);
    await online.removeCloudSave(kept!.slot);
    expect(await online.cloudSaves()).toEqual([]);
    await online.shareMap(save, { name, size: 128 });
    const shared = (await online.maps(name)).find((map) => map.name === name)!;
    await online.withdrawMap(shared.id);
    expect(await online.maps(name)).toEqual([]);
    for (const best_ticks of [null, 900, 1200]) await online.api.saveMission({ mission: "dry-well", best_ticks });
    expect(await online.api.campaign()).toEqual([{ mission: "dry-well", best_ticks: 900 }]);

    await expect(online.deleteAccount("a long password 1")).rejects.toMatchObject({ code: "wrong_password" });
    await online.deleteAccount("a longer password 2");
    expect(online.account.value).toBeUndefined();
    await expect(online.signIn(`${name} II`, "a longer password 2")).rejects.toMatchObject({ code: "wrong_password" });
  });

  it("blocks and reports somebody", async () => {
    const [one, other] = [await player(), await player()];
    const id = other.online.account.value!.id;
    const changes = one.online.friendsChanged.value;
    await one.online.block(id, true);
    expect(await one.online.friends()).toMatchObject([{ id, blocked: true }]);
    await until("word of the block", () => one.online.friendsChanged.value > changes);
    await expect(other.online.addFriend(one.online.account.value!.name)).rejects.toBeInstanceOf(OnlineError);
    await one.online.block(id, false);
    expect(await one.online.friends()).toEqual([]);
    await one.online.report(id, "spam", "One line after the other");
    await expect(one.online.report(one.online.account.value!.id, "spam", "")).rejects.toBeInstanceOf(OnlineError);
    await expect(one.online.reports()).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("shows a profile, and changes it only to what was earned", async () => {
    const { online } = await player();
    await online.dress({ portrait: 3, banner: 2 });
    expect(online.account.value).toMatchObject({ portrait: 3, look: { banner: 2, title: "" } });
    await expect(online.dress({ banner: BANNERS.length - 1 })).rejects.toMatchObject({ code: "not_allowed" });
    await expect(online.dress({ title: "sultan" })).rejects.toMatchObject({ code: "not_allowed" });
    const page = await online.player(online.account.value!.id);
    expect(page).toMatchObject({ profile: { avatar: 3, look: { banner: 2 } }, peak: null, full_weeks: 0 });
    const week = await online.week();
    expect(week.missions.map(({ mission }) => MISSIONS.some(({ key }) => key === mission))).toEqual([true, true, true]);
    expect(week.renews).toBeGreaterThan(Date.now());
    expect((await online.leaderboard("ffa")).ends).toBeGreaterThan(Date.now());
  });

  it("waits in a queue and leaves it", async () => {
    const { online } = await player();
    await expect(online.findMatch("ffa", true)).rejects.toMatchObject({ code: "not_allowed" });
    await online.findMatch("ffa", false);
    expect(await until("queue", () => online.queue.value)).toMatchObject({ mode: "ffa", ranked: false, needed: 10 });
    await online.stopSearching();
    await until("no queue", () => !online.queue.value);
  });

  it("plays a room match, survives a lost connection and gives up", async () => {
    const [host, guest] = [await player(), await player()];
    await host.online.createRoom(settings);
    const room = await until("room", () => host.online.room.value);
    await expect(guest.online.joinRoom("NOPE99")).rejects.toBeInstanceOf(OnlineError);
    await guest.online.joinRoom(room.code);
    await guest.online.sendChat("salam");
    await until("chat", () => host.online.chat.value.some(({ text }) => text === "salam"));
    await guest.online.setReady(true);
    await until("ready", () => host.online.room.value?.seatList.every(({ player }) => player?.ready));
    await host.online.startMatch();

    await until("views", () => host.views.length > 10 && guest.views.length > 10);
    expect(host.views[0]!.tiles.count).toBe(128 * 128);
    expect(host.views.every((view, i) => i === 0 || view.tick > host.views[i - 1]!.tick)).toBe(true);
    expect(ViewHeaderRecord.viewer(host.views[0]!.words, 0)).toBe(0);
    const link = host.links[0]!;
    expect(await link.send([Command.move, 100, 100, 0, 0, 1, 999_999])).not.toBe(Reject.ok);

    const watcher = await player();
    await watcher.online.spectate(room.code);
    await until("late views", () => watcher.views.length > 3);
    expect(watcher.online.delay.value).toBeGreaterThan(0);
    watcher.links[0]!.close();
    await watcher.online.leaveRoom();
    expect(watcher.online.reconnectSeconds.value).toBeUndefined();

    // Cut the cable below the client, which must come back by itself with a full view.
    const before = host.views.length;
    sockets[0]!.close();
    await until("reconnecting", () => host.online.connection.value === "reconnecting");
    expect(host.online.reconnectSeconds.value).toBeGreaterThan(0);
    await until("return", () => host.online.connection.value === "online" && host.views.length > before + 5);
    expect(host.views.slice(before).some((view) => view.tiles.count === 128 * 128)).toBe(true);
    expect(host.online.reconnectSeconds.value).toBeUndefined();

    expect(await guest.links[0]!.send([Command.surrender, 0, 0, 0, 0, 0])).toBe(Reject.ok);
    const over = await until("end", () => host.online.matchOver.value);
    expect(over.result.players[0]!.outcome).toBe("victory");
    // Too short to earn anything.
    expect(host.online.settled.value).toMatchObject({ id: over.id, result: { place: 1, rating: null }, reward: { experience: 0, ranked_games: 0 } });
    host.links[0]!.close();
    await until("history", async () => (await host.online.history()).length === 1);
    expect((await host.online.history())[0]).toMatchObject({ won: true, place: 1, sides: 2, ratingChange: undefined, hasReplay: true });
  });
});
