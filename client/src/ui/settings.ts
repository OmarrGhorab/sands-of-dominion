import { effect, signal, type Signal } from "@preact/signals";
import { TILT } from "../game/contract";
import type { Quality } from "../game/quality";
import { restoreBindings, type Bindings, type BindingPreset } from "../input/bindings";
import type { Language } from "../localization";
import type { Memories } from "../rivals/memory";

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
  /** Degrees above the horizon, within `TILT`. */
  cameraAngle: number;
  /** Keys, the middle mouse button and two fingers may turn the land. */
  freeCamera: boolean;
  preset: BindingPreset;
  bindings: Bindings;
  autosave: boolean;
  hints: boolean;
  /** What the rulers remember. Kept here because it belongs to the player, on every device. */
  rivals: Memories;
}

/** What belongs to the player and not to the screen, the speakers or the graphics card in front of them. */
export const PERSONAL = ["language", "palette", "colorblind", "reducedMotion", "subtitles", "edgeScroll", "cameraSpeed", "cameraAngle", "freeCamera", "preset", "bindings", "autosave", "hints", "rivals"] as const satisfies readonly (keyof Settings)[];
export type PersonalSettings = Pick<Settings, (typeof PERSONAL)[number]>;

const KEY = "sod.settings";
const OWNER = "sod.settings.owner";

export function defaultSettings(): Settings {
  const arabic = typeof navigator !== "undefined" && navigator.language.startsWith("ar");
  const still = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    language: arabic ? "ar" : "en", palette: "amber", textScale: 1, colorblind: false, reducedMotion: still, subtitles: false, quality: "auto",
    volumes: { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7, voice: 0.8, interface: 0.7 }, muted: false,
    edgeScroll: true, cameraSpeed: 1, cameraAngle: TILT.usual, freeCamera: false, preset: "explorer", bindings: restoreBindings({}, "explorer"), autosave: true, hints: true, rivals: {},
  };
}

/** Player settings, kept in local storage because they must be known before the first frame. */
export class SettingsStore {
  readonly signal: Signal<Settings>;
  /** The account these settings followed last, and when they were last changed. */
  #owner = "";
  #changed = 0;

  constructor(private readonly storage: Storage | undefined = globalThis.localStorage) {
    const base = defaultSettings();
    let saved: Partial<Settings> = {};
    try {
      saved = JSON.parse(storage?.getItem(KEY) ?? "{}") as Partial<Settings>;
      const { owner = "", changed = 0 } = JSON.parse(storage?.getItem(OWNER) ?? "{}") as { owner?: string; changed?: number };
      [this.#owner, this.#changed] = [owner, changed];
    } catch { /* A damaged entry is replaced by the defaults. */ }
    this.signal = signal({ ...base, ...saved, volumes: { ...base.volumes, ...saved.volumes }, bindings: restoreBindings(saved.bindings ?? {}, saved.preset ?? base.preset) });
    effect(() => {
      try {
        // Only what the player changed, so that a better default reaches everybody who never touched it.
        const changed = Object.entries(this.signal.value).filter(([key, value]) => key in base && JSON.stringify(value) !== JSON.stringify(base[key as keyof Settings]));
        storage?.setItem(KEY, JSON.stringify(Object.fromEntries(changed)));
      } catch { /* Private windows may refuse storage; the settings then last for the visit. */ }
    });
  }

  get value(): Settings { return this.signal.value; }
  get owner(): string { return this.#owner; }
  get changed(): number { return this.#changed; }
  update(patch: Partial<Settings>): void {
    if (PERSONAL.some((key) => key in patch)) this.#belongTo(this.#owner, Date.now());
    this.signal.value = { ...this.signal.peek(), ...patch };
  }

  personal(): PersonalSettings { return Object.fromEntries(PERSONAL.map((key) => [key, this.signal.peek()[key]])) as unknown as PersonalSettings; }
  own(account: string): void { this.#belongTo(account, this.#changed); }
  /** Takes over what an account remembers. */
  adopt(settings: Partial<PersonalSettings>, changed: number, account: string): void {
    this.#belongTo(account, changed);
    const old = this.signal.peek();
    const preset = settings.preset ?? old.preset;
    this.signal.value = { ...old, ...settings, preset, bindings: settings.bindings ? restoreBindings(settings.bindings, preset) : old.bindings };
  }
  #belongTo(owner: string, changed: number): void {
    [this.#owner, this.#changed] = [owner, changed];
    try {
      this.storage?.setItem(OWNER, JSON.stringify({ owner, changed }));
    } catch { /* As above. */ }
  }
}
