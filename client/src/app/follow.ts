import { effect } from "@preact/signals";
import type { ReadonlySignal } from "@preact/signals";
import { achievementsOf } from "../campaign/feats";
import type { Account } from "../network/contract";
import type { Api } from "../network/online/api";
import type { SaveStore } from "../saves/store";
import { PERSONAL, type PersonalSettings, type SettingsStore } from "../ui/settings";

/** Long enough for a player to finish dragging a slider. */
const QUIET_MS = 2000;

type Shelf = Pick<Api, "campaign" | "saveMission" | "achievements" | "claimAchievement" | "settings" | "saveSettings">;

/**
 * Brings finished missions to the account, and those of other devices here. The best time wins on both sides. Then claims
 * what all of them together have earned.
 */
export async function followCampaign(api: Shelf, saves: SaveStore, missions: readonly string[]): Promise<void> {
  const there = new Map((await api.campaign()).map(({ mission, best_ticks }) => [mission, best_ticks ?? undefined]));
  for (const [mission, ticks] of there) await saves.completeMission(mission, ticks);
  const progress = await saves.campaignProgress();
  for (const [mission, ticks] of progress) {
    if (!there.has(mission) || ticks !== there.get(mission)) await api.saveMission({ mission, best_ticks: ticks ?? null });
  }
  const claims = new Set(achievementsOf(progress, missions));
  if (!claims.size) return;
  for (const { id, earned } of await api.achievements()) if (earned === null && claims.has(id)) await api.claimAchievement(id);
}

/**
 * Brings a player's choices along. On a device that last belonged to somebody else, or to nobody, the account's copy
 * wins. On the player's own device the newer one does.
 */
export async function followSettings(api: Shelf, settings: SettingsStore, account: string): Promise<void> {
  const there = (await api.settings()) as (Partial<PersonalSettings> & { changed?: number }) | null;
  const at = there?.changed ?? 0;
  if (there && (settings.owner !== account || at > settings.changed)) settings.adopt(Object.fromEntries(PERSONAL.flatMap((key) => (there[key] === undefined ? [] : [[key, there[key]]]))), at, account);
  else {
    settings.own(account);
    if (!there || settings.changed > at) await api.saveSettings({ ...settings.personal(), changed: settings.changed });
  }
}

/** Keeps the account and this device alike for as long as somebody is signed in. Offline, the next sign-in catches up. */
export function follow(api: Shelf, account: ReadonlySignal<Account | undefined>, saves: SaveStore, settings: SettingsStore, missions: readonly string[]): void {
  let following: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const quietly = (work: Promise<void>): void => void work.catch((error: unknown) => console.warn("The account could not be brought up to date", error));
  effect(() => {
    const id = account.value?.id;
    if (id === following) return;
    following = id;
    if (id) quietly(Promise.all([followCampaign(api, saves, missions), followSettings(api, settings, id)]).then(() => undefined));
  });
  effect(() => {
    void settings.signal.value;
    clearTimeout(timer);
    // What was just adopted is newer nowhere, so this finds nothing to send.
    timer = setTimeout(() => { if (following && settings.owner === following) quietly(followSettings(api, settings, following)); }, QUIET_MS);
  });
}
