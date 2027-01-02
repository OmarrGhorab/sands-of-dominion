/** Every remappable action, grouped as the settings screen shows them. */
export const ACTION_GROUPS = {
  camera: ["cameraUp", "cameraDown", "cameraLeft", "cameraRight", "rotateLeft", "rotateRight", "zoomIn", "zoomOut", "jumpToEvent"],
  army: ["attackMove", "patrol", "hold", "stop", "guard", "regroup", "retreat", "torches", "cycleSelection", "selectArmy"],
  ruler: ["powerRally", "powerCharge", "powerStand", "selectRuler"],
  building: ["openBuild", "rotateBuilding", "demolish", "cycleOverlay"],
  panels: ["inventory", "economy", "military", "diplomacy", "research", "objectives", "performance"],
  game: ["menu", "pause", "slower", "faster", "quickSave", "quickLoad"],
} as const;
export type Action = (typeof ACTION_GROUPS)[keyof typeof ACTION_GROUPS][number];
export const ACTIONS = Object.values(ACTION_GROUPS).flat() as readonly Action[];

/** A key as `Ctrl+Shift+Alt+<KeyboardEvent.code>`, so bindings follow the key's place on any keyboard layout. */
export type Chord = string;
export type Bindings = Readonly<Record<Action, readonly Chord[]>>;
export type BindingPreset = "explorer" | "commander";

const SHARED = {
  rotateLeft: ["KeyQ"], rotateRight: ["KeyE"], zoomIn: ["PageUp"], zoomOut: ["PageDown"], jumpToEvent: ["Space"],
  guard: ["KeyG"], regroup: ["KeyU"], retreat: ["KeyZ"], torches: ["KeyL"], cycleSelection: ["KeyC"], selectArmy: ["Ctrl+KeyA"],
  powerRally: ["KeyY"], powerCharge: ["KeyK"], powerStand: ["KeyN"], selectRuler: ["Shift+KeyY"],
  openBuild: ["KeyB"], rotateBuilding: ["KeyR"], demolish: ["Delete"], cycleOverlay: ["KeyV"],
  inventory: ["Tab", "KeyI"], economy: ["F1"], military: ["F2"], diplomacy: ["F3"], research: ["F4"], objectives: ["KeyO"], performance: ["Shift+F3"],
  menu: ["Escape"], slower: ["Minus", "NumpadSubtract"], faster: ["Equal", "NumpadAdd"], quickSave: ["F5"], quickLoad: ["F9"],
} as const;

/** `explorer` moves the camera with WASD. `commander` leaves the letters to the army, as classic strategy games do. */
export function defaultBindings(preset: BindingPreset): Bindings {
  return preset === "explorer"
    ? { ...SHARED, cameraUp: ["KeyW", "ArrowUp"], cameraDown: ["KeyS", "ArrowDown"], cameraLeft: ["KeyA", "ArrowLeft"], cameraRight: ["KeyD", "ArrowRight"], attackMove: ["KeyF"], patrol: ["KeyT"], hold: ["KeyH"], stop: ["KeyX"], pause: ["KeyP", "Pause"] }
    : { ...SHARED, cameraUp: ["ArrowUp"], cameraDown: ["ArrowDown"], cameraLeft: ["ArrowLeft"], cameraRight: ["ArrowRight"], attackMove: ["KeyA"], patrol: ["KeyP"], hold: ["KeyH"], stop: ["KeyS"], pause: ["Pause", "Backquote"] };
}

/** Bindings from an earlier visit. An action that is new since then takes its default keys from whatever held them. */
export function restoreBindings(saved: Partial<Bindings>, preset: BindingPreset): Bindings {
  const defaults = defaultBindings(preset);
  const taken = new Set(ACTIONS.filter((action) => !saved[action]).flatMap((action) => defaults[action]));
  return Object.fromEntries(ACTIONS.map((action) => {
    const kept = saved[action]?.filter((key) => !taken.has(key));
    return [action, !kept || (!kept.length && saved[action]?.length) ? defaults[action] : kept];
  })) as Record<Action, readonly Chord[]>;
}

type KeyPress = Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">;
const MODIFIER = /^(Control|Shift|Alt|Meta)(Left|Right)$/;

export function chordOf(event: KeyPress): Chord | undefined {
  if (MODIFIER.test(event.code) || !event.code) return undefined;
  return `${event.ctrlKey || event.metaKey ? "Ctrl+" : ""}${event.shiftKey ? "Shift+" : ""}${event.altKey ? "Alt+" : ""}${event.code}`;
}

/** The action for a key press. Shift also queues orders, so an unmatched Shift is ignored. */
export function actionFor(bindings: Bindings, event: KeyPress): Action | undefined {
  const chord = chordOf(event);
  if (!chord) return undefined;
  const find = (wanted: Chord): Action | undefined => ACTIONS.find((action) => bindings[action].includes(wanted));
  return find(chord) ?? find(chord.replace("Shift+", ""));
}

/** Gives `action` a new first key and takes that key away from any other action. Returns who lost it. */
export function rebind(bindings: Bindings, action: Action, chord: Chord): { bindings: Bindings; displaced: Action | undefined } {
  const displaced = ACTIONS.find((other) => other !== action && bindings[other].includes(chord));
  const next = { ...bindings, [action]: [chord, ...bindings[action].slice(1).filter((key) => key !== chord)] };
  if (displaced) next[displaced] = bindings[displaced].filter((key) => key !== chord);
  return { bindings: next, displaced };
}

const KEY_LABELS: Record<string, string> = {
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", Delete: "Del", Minus: "-", Equal: "+", Backquote: "`", NumpadAdd: "Num +", NumpadSubtract: "Num -",
  PageUp: "PgUp", PageDown: "PgDn", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\",
};
/** Short text for a key cap. Key names stay Latin in Arabic because that is what the keyboard shows. */
export function chordLabel(chord: Chord | undefined): string {
  if (!chord) return "–";
  return chord.split("+").filter(Boolean).map((part) => KEY_LABELS[part] ?? part.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Num ")).join("+");
}
