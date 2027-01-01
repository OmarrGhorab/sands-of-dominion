import { effect, signal, type Signal } from "@preact/signals";
import type { Quality } from "../game/contract";
import { defaultBindings, restoreBindings, type Bindings, type BindingPreset } from "../input/bindings";
import type { Language } from "../localization";

export const VOLUMES = ["master", "music", "effects", "ambience", "voice", "interface"] as const;
export type Volume = (typeof VOLUMES)[number];

/** The palettes of the interface, as `tokens.css` defines them. */
export const PALETTES = ["amber", "olive", "turquoise"] as const;
export type Palette = (typeof PALETTES)[number];

export interface Settings {
  language: Language;
  palette: Palette;
  /** Multiplies every text and control size. */
  textScale: number;
  colorblind: boolean;
  reducedMotion: boolean;
  subtitles: boolean;
  quality: Quality;
  /** 0 to 1 each. */
  volumes: Record<Volume, number>;
  muted: boolean;
  edgeScroll: boolean;
  /** 0.5 to 2. */
  cameraSpeed: number;
  preset: BindingPreset;
  bindings: Bindings;
  autosave: boolean;
  hints: boolean;
}

const KEY = "sod.settings";

export function defaultSettings(): Settings {
  const arabic = typeof navigator !== "undefined" && navigator.language.startsWith("ar");
  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    language: arabic ? "ar" : "en", palette: "amber", textScale: 1, colorblind: false, reducedMotion: still, subtitles: false, quality: "auto",
    volumes: { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7, voice: 0.8, interface: 0.7 }, muted: false,
    edgeScroll: true, cameraSpeed: 1, preset: "explorer", bindings: defaultBindings("explorer"), autosave: true, hints: true,
  };
}

/** Player settings, kept in local storage because they must be known before the first frame. */
export class SettingsStore {
  readonly signal: Signal<Settings>;

  constructor(storage: Storage | undefined = globalThis.localStorage) {
    const base = defaultSettings();
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(storage?.getItem(KEY) ?? "{}") as Partial<Settings>;
    } catch { /* A damaged entry is replaced by the defaults. */ }
    this.signal = signal({ ...base, ...saved, volumes: { ...base.volumes, ...saved.volumes }, bindings: restoreBindings(saved.bindings ?? {}, saved.preset ?? base.preset) });
    effect(() => {
      try {
        storage?.setItem(KEY, JSON.stringify(this.signal.value));
      } catch { /* Private windows may refuse storage; the settings then last for the visit. */ }
    });
  }

  get value(): Settings { return this.signal.value; }
  update(patch: Partial<Settings>): void { this.signal.value = { ...this.signal.peek(), ...patch }; }
}
