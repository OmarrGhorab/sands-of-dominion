/** Ten players on a real server with the real rules: `server/scripts/play-test.sh` starts it and sets its address. */
import { describe, expect, it, onTestFinished } from "vitest";
import { Reject } from "../../generated/interface";
import type { GameLink } from "../../game/contract";
import { commands } from "../../input/orders";
import { Online } from "./online";

const server = process.env.SOD_SERVER;
const REALMS = 10;
const until = (test: () => boolean): Promise<void> => expect.poll(test, { timeout: 30_000, interval: 50 }).toBe(true);

describe.runIf(server)("ten players", { timeout: 120_000 }, () => {
  it("win or lose rating by how long their realm stood", async () => {
    const players = await Promise.all(Array.from({ length: REALMS }, async (_, i) => {
      const online = new Online(server!);
      const playing = new Promise<GameLink>((resolve) => online.onMatch((link) => link.onView(() => resolve(link))));
      await online.register(`Crowd${i}n${Date.now() % 1e8}`, "four camels in the rain");
      onTestFinished(() => online.signOut().catch(() => undefined));
      return { online, playing };
    }));
    for (const { online } of players) await online.findMatch("ffa", true);
    const links = await Promise.all(players.map(({ playing }) => playing));

    const [last, ...rest] = players;
    for (const [i, { online }] of rest.entries()) {
      expect(await links[i + 1]!.send(commands.surrender())).toBe(Reject.ok);
      await until(() => online.settled.value !== undefined);
      expect(online.settled.value!.result.place).toBe(REALMS - i);
    }
    // Whoever fell first is free for the next match, while the last ones may still fight.
    const first = rest[0]!.online;
    links[1]!.close();
    await first.findMatch("ffa", true);
    await until(() => first.queue.value?.players === 1);

    await until(() => last!.online.matchOver.value !== undefined);
    expect(last!.online.matchOver.value!.result).toMatchObject({ reason: "conquest" });
    const changes = [...rest, last!].map(({ online }) => { const { before, after } = online.settled.value!.result.rating!; return after - before; });
    expect(changes).toEqual([...changes].sort((a, b) => a - b));
    expect(changes[0]).toBeLessThan(0);
    expect(changes[REALMS - 1]).toBeGreaterThan(0);
    expect(last!.online.settled.value).toMatchObject({ result: { place: 1, outcome: "victory", conquests: 0 }, reward: { ranked_games: 1, experience: 0 } });
    expect((await last!.online.history())[0]).toMatchObject({ place: 1, sides: REALMS, hasReplay: true });
    // Nobody is on the board before the placement matches are played.
    expect((await first.leaderboard("ffa")).entries).toEqual([]);
  });
});
