import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { AudioEngine } from "../audio/engine";
import type { Localization } from "../localization";
import type { SettingsStore } from "./settings";

/** What every screen and component may use. */
export interface Services {
  readonly settings: SettingsStore;
  readonly localization: Localization;
  readonly audio: AudioEngine;
}

export const ServicesContext = createContext<Services | undefined>(undefined);

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error("Components must render inside mount()");
  return services;
}
export const useText = (): Localization => useServices().localization;
