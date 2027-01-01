import type { JSX } from "preact";
import { useServices } from "../context";
import { Icon } from "./Icon";

interface SwitchProps { label: string; info?: string; checked: boolean; onChange: (checked: boolean) => void }

/** An on/off switch for settings that apply at once. */
export function Toggle({ label, info, checked, onChange }: SwitchProps): JSX.Element {
  const { audio } = useServices();
  return (
    <button type="button" role="switch" aria-checked={checked} class="sod-toggle" onClick={() => { audio.play("tick"); onChange(!checked); }}>
      <span class="sod-toggle-text"><span>{label}</span>{info && <small>{info}</small>}</span>
      <span class="sod-toggle-track" aria-hidden="true"><span class="sod-toggle-knob" /></span>
    </button>
  );
}

/** A check box for choices inside a form or list. */
export function Checkbox({ label, checked, onChange }: SwitchProps): JSX.Element {
  const { audio } = useServices();
  return (
    <button type="button" role="checkbox" aria-checked={checked} class="sod-checkbox" onClick={() => { audio.play("tick"); onChange(!checked); }}>
      <span class="sod-checkbox-box" aria-hidden="true">{checked && <Icon name="check" />}</span><span>{label}</span>
    </button>
  );
}
