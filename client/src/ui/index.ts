import { computed } from "@preact/signals";
import { AudioEngine } from "../audio/engine";
import { Localization } from "../localization";
import type { Services } from "./context";
import { SettingsStore } from "./settings";

export type { Services } from "./context";
export { createHud, type HudHandle, type HudOptions, type MatchClock, type MatchSaves, type Objective } from "./hud";
export { createFailure, type FailureOptions } from "./screens/failure";
export { createEditor } from "./editor";
export { createBuilder } from "./siege/Builder";
export type { SiegePlace } from "./screens/siege/Siege";
export { nameOfCastle, type Assault, type Target } from "./screens/siege/target";
export { goalText } from "./editor/goals";
export { createMenu, configWords, type MenuOptions, type Screen as MenuScreen, type Mission, type SkirmishSetup } from "./screens";

/** Settings, text and sound, shared by the menu and every match. Create them once. */
export function createServices(storage?: Storage): Services {
  const settings = new SettingsStore(storage);
  return { settings, localization: new Localization(computed(() => settings.signal.value.language)), audio: new AudioEngine(settings) };
}
