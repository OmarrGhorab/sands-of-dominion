import type { ComponentChildren, JSX } from "preact";
import { useServices } from "../context";
import type { IconName } from "../icons";
import { Icon } from "./Icon";
import { KeyCap } from "./KeyCap";
import { Tooltip } from "./Tooltip";

interface ButtonProps {
  variant?: "primary" | "secondary" | "danger" | "quiet";
  size?: "small" | "normal" | "large";
  icon?: IconName;
  onClick: () => void;
  disabled?: boolean;
  /** Why the button is disabled, or extra help. Shown as a tooltip. */
  hint?: string | undefined;
  pressed?: boolean;
  autoFocus?: boolean;
  class?: string;
  children: ComponentChildren;
}

/** Disabled buttons keep focus and their tooltip, so a player can always find out why. */
export function Button({ variant = "secondary", size = "normal", icon, onClick, disabled, hint, pressed, autoFocus, class: extra, children }: ButtonProps): JSX.Element {
  const { audio } = useServices();
  const button = (
    <button type="button" class={`sod-button sod-${variant} sod-${size}${extra ? ` ${extra}` : ""}`} aria-disabled={disabled || undefined} aria-pressed={pressed} data-autofocus={autoFocus || undefined}
      onClick={() => { if (disabled) { audio.play("denied"); return; } audio.play("click"); onClick(); }}>
      {icon && <Icon name={icon} />}<span>{children}</span>
    </button>
  );
  return hint ? <Tooltip content={() => <p>{hint}</p>}>{button}</Tooltip> : button;
}

interface IconButtonProps {
  /** An icon by its name, or a picture that fills the button. */
  icon: IconName | JSX.Element;
  label: string;
  /** Second line of the tooltip. */
  info?: string | undefined;
  onClick: (event: MouseEvent) => void;
  keys?: string | undefined;
  showKeys?: boolean;
  active?: boolean | undefined;
  /** Set for controls that toggle, so that assistive technology hears the state. */
  toggle?: boolean;
  disabled?: boolean;
  danger?: boolean;
  mirror?: boolean;
  size?: "small" | "normal" | "large";
  badge?: number | undefined;
}

export function IconButton({ icon, label, info, onClick, keys, showKeys, active, toggle, disabled, danger, mirror, size = "normal", badge }: IconButtonProps): JSX.Element {
  const { audio } = useServices();
  return (
    <Tooltip content={() => <><p class="sod-tip-row"><strong>{label}</strong>{keys && <KeyCap>{keys}</KeyCap>}</p>{info && <p class="sod-second">{info}</p>}</>}>
      <button type="button" class={`sod-icon-button sod-${size}${active ? " is-active" : ""}${danger ? " is-danger" : ""}${typeof icon === "string" ? "" : " has-picture"}`} aria-pressed={toggle ? !!active : undefined} aria-disabled={disabled || undefined}
        onClick={(event) => { if (disabled) { audio.play("denied"); return; } audio.play("click"); onClick(event); }}>
        {typeof icon === "string" ? <Icon name={icon} mirror={mirror ?? false} /> : icon}<span class="sod-hidden">{label}</span>
        {showKeys && keys && <span class="sod-keys" dir="ltr" aria-hidden="true">{keys}</span>}
        {!!badge && <span class="sod-badge">{badge}</span>}
      </button>
    </Tooltip>
  );
}
