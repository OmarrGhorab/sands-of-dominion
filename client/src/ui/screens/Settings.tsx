import type { JSX } from "preact";
import { useLayoutEffect, useState } from "preact/hooks";
import { TILT } from "../../game/contract";
import { detailOf, LEVELS, pixelRatio, sharpnessFor, type Detail, type Level } from "../../game/quality";
import { ACTION_GROUPS, chordLabel, chordOf, defaultBindings, rebind, type Action, type BindingPreset } from "../../input/bindings";
import type { Language, MessageKey } from "../../localization";
import { Button, Segmented, Slider, Tabs, Toggle, type Tab } from "../components";
import { useServices } from "../context";
import { PALETTES, VOLUMES, type Palette } from "../settings";

type Page = "general" | "graphics" | "audio" | "controls" | "accessibility";
const GRADES = Object.keys(LEVELS) as Level[];

function Graphics(): JSX.Element {
  const { settings, localization: text } = useServices();
  const { quality } = settings.signal.value;
  const own = typeof quality === "object";
  const detail = detailOf(quality), screen = devicePixelRatio;
  const change = (patch: Partial<Detail>): void => settings.update({ quality: { ...detail, ...patch } });
  const percent = (share: number): string => text.percent(Math.round(share * 100));
  return (
    <>
      <Segmented label={text.t("settings.quality")} value={own ? "custom" : quality} options={(["auto", ...GRADES, "custom"] as const).map((value) => ({ value, label: text.t(`quality.${value}`) }))} onChange={(next) => settings.update({ quality: next === "custom" ? { ...detail } : next })} />
      {quality === "auto" && <p class="sod-second">{text.t("settings.quality.info")}</p>}
      {own && <>
        <Slider label={text.t("detail.sharpness")} value={pixelRatio(detail.sharpness, screen) / Math.min(screen, 2)} min={0.4} max={1} step={0.05} format={percent} onChange={(share) => change({ sharpness: sharpnessFor(share, screen) })} />
        <Segmented label={text.t("detail.shadows")} value={detail.shadows} options={GRADES.map((grade) => ({ value: LEVELS[grade].shadows as number, label: text.t(`quality.${grade}`) }))} onChange={(shadows) => change({ shadows })} />
        <Slider label={text.t("detail.particles")} value={detail.particles} min={0} max={1.5} step={0.05} format={percent} onChange={(particles) => change({ particles })} />
        <Slider label={text.t("detail.plants")} value={detail.plants} min={0} max={1.3} step={0.05} format={percent} onChange={(plants) => change({ plants })} />
        <Toggle label={text.t("detail.full")} info={text.t("detail.full.info")} checked={detail.simpler === 0} onChange={(full) => change({ simpler: full ? 0 : LEVELS.medium.simpler })} />
      </>}
    </>
  );
}

function Controls(): JSX.Element {
  const { settings, localization: text } = useServices();
  const { bindings, preset, edgeScroll, cameraSpeed, cameraAngle, freeCamera } = settings.signal.value;
  const [waiting, setWaiting] = useState<Action>();
  const [displaced, setDisplaced] = useState<Action>();
  // Before the next frame, or a quick key press would be lost.
  useLayoutEffect(() => {
    if (!waiting) return;
    // Captured before anything else, so that Escape and Tab can be reached by the dialog only after this ends.
    const listen = (event: KeyboardEvent): void => {
      const chord = chordOf(event);
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!chord) return;
      if (chord !== "Escape" || waiting === "menu") {
        const result = rebind(settings.value.bindings, waiting, chord);
        settings.update({ bindings: result.bindings });
        setDisplaced(result.displaced);
      }
      setWaiting(undefined);
    };
    addEventListener("keydown", listen, true);
    return () => removeEventListener("keydown", listen, true);
  }, [waiting]);
  return (
    <>
      <div class="sod-columns">
        <Segmented label={text.t("settings.preset")} value={preset} options={(["explorer", "commander"] as const).map((value) => ({ value, label: text.t(`settings.preset.${value}`) }))} onChange={(next: BindingPreset) => settings.update({ preset: next, bindings: defaultBindings(next) })} />
        <Slider label={text.t("settings.cameraSpeed")} value={cameraSpeed} min={0.5} max={2} step={0.1} format={(value) => text.percent(Math.round(value * 100))} onChange={(value) => settings.update({ cameraSpeed: value })} />
        <Slider label={text.t("settings.cameraAngle")} value={cameraAngle} min={TILT.flat} max={TILT.steep} step={1} format={(value) => `${text.number(value)}°`} onChange={(value) => settings.update({ cameraAngle: value })} />
      </div>
      <p class="sod-second">{text.t(`settings.preset.${preset}.info`)}</p>
      <Toggle label={text.t("settings.edgeScroll")} info={text.t("settings.edgeScroll.info")} checked={edgeScroll} onChange={(value) => settings.update({ edgeScroll: value })} />
      <Toggle label={text.t("settings.freeCamera")} info={text.t("settings.freeCamera.info")} checked={freeCamera} onChange={(value) => settings.update({ freeCamera: value })} />
      {displaced && <p class="is-warning" role="status">{text.t("settings.displaced", { name: text.t(`action.${displaced}`) })}</p>}
      {Object.entries(ACTION_GROUPS).map(([group, actions]) => (
        <section key={group}>
          <h3>{text.t(`keys.${group}` as MessageKey)}</h3>
          <ul class="sod-bindings">
            {actions.map((action) => (
              <li key={action}>
                <span>{text.t(`action.${action}`)}</span>
                <button type="button" class={`sod-binding${waiting === action ? " is-waiting" : ""}`} aria-label={text.t("settings.rebind", { name: text.t(`action.${action}`), key: chordLabel(bindings[action][0]) })} onClick={() => { setDisplaced(undefined); setWaiting(action); }}>
                  {waiting === action ? text.t("settings.pressKey") : <bdi dir="ltr">{bindings[action].length ? bindings[action].map(chordLabel).join("  ·  ") : "–"}</bdi>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section>
        <h3>{text.t("keys.fixed")}</h3>
        <ul class="sod-bindings">{(["select", "add", "box", "same", "order", "queue", "group", "recall", "pan", "zoom", "touch"] as const).map((key) => <li key={key}><span>{text.t(`keys.${key}`)}</span><span class="sod-second">{text.t(`keys.${key}.how`)}</span></li>)}</ul>
      </section>
      <Button onClick={() => settings.update({ bindings: defaultBindings(preset) })}>{text.t("settings.resetKeys")}</Button>
    </>
  );
}

export function SettingsView(): JSX.Element {
  const { settings, localization: text, audio } = useServices();
  const [page, setPage] = useState<Page>("general");
  const value = settings.signal.value;
  const tabs: readonly Tab<Page>[] = [
    { id: "general", label: text.t("settings.general"), icon: "settings" }, { id: "graphics", label: text.t("settings.graphics"), icon: "graphics" }, { id: "audio", label: text.t("settings.audio"), icon: "sound" },
    { id: "controls", label: text.t("settings.controls"), icon: "controls" }, { id: "accessibility", label: text.t("settings.accessibility"), icon: "accessibility" },
  ];
  return (
    <Tabs vertical label={text.t("settings.title")} tabs={tabs} value={page} onChange={setPage} class="sod-settings">
      {page === "general" && <>
        <Segmented label={text.t("settings.language")} value={value.language} options={[{ value: "en", label: "English" }, { value: "ar", label: "العربية" }]} onChange={(language: Language) => settings.update({ language })} />
        <Segmented label={text.t("settings.palette")} value={value.palette} options={PALETTES.map((palette) => ({ value: palette, label: text.t(`palette.${palette}`), art: <i class="sod-palette" data-palette={palette} /> }))} onChange={(palette: Palette) => settings.update({ palette })} />
        <Toggle label={text.t("settings.hints")} info={text.t("settings.hints.info")} checked={value.hints} onChange={(hints) => settings.update({ hints })} />
        <Toggle label={text.t("settings.autosave")} info={text.t("settings.autosave.info")} checked={value.autosave} onChange={(autosave) => settings.update({ autosave })} />
        <Toggle label={text.t("settings.clips")} info={text.t("settings.clips.info")} checked={value.clips} onChange={(clips) => settings.update({ clips })} />
      </>}
      {page === "graphics" && <>
        <Graphics />
      </>}
      {page === "audio" && <>
        <Toggle label={text.t("settings.mute")} checked={value.muted} onChange={(muted) => settings.update({ muted })} />
        {VOLUMES.map((name) => <Slider key={name} label={text.t(`volume.${name}`)} value={value.volumes[name]} min={0} max={1} step={0.05} format={(level) => text.percent(Math.round(level * 100))} onChange={(level) => { settings.update({ volumes: { ...value.volumes, [name]: level } }); if (name === "effects") audio.play("hammer"); else if (name === "voice") audio.speaker.tell("guard.select.1"); }} />)}
      </>}
      {page === "controls" && <Controls />}
      {page === "accessibility" && <>
        <Slider label={text.t("settings.textScale")} value={value.textScale} min={0.85} max={1.4} step={0.05} format={(scale) => text.percent(Math.round(scale * 100))} onChange={(textScale) => settings.update({ textScale })} />
        <Toggle label={text.t("settings.colorblind")} info={text.t("settings.colorblind.info")} checked={value.colorblind} onChange={(colorblind) => settings.update({ colorblind })} />
        <Toggle label={text.t("settings.reducedMotion")} info={text.t("settings.reducedMotion.info")} checked={value.reducedMotion} onChange={(reducedMotion) => settings.update({ reducedMotion })} />
        <Toggle label={text.t("settings.subtitles")} info={text.t("settings.subtitles.info")} checked={value.subtitles} onChange={(subtitles) => settings.update({ subtitles })} />
      </>}
    </Tabs>
  );
}
