import type { ComponentChildren, JSX } from "preact";
import { useText } from "../context";
import type { IconName } from "../icons";
import { IconButton } from "./Button";
import { Icon } from "./Icon";

/** Brass studs in the four corners, as on the approved console panels. */
export const Studs = (): JSX.Element => <span class="sod-studs" aria-hidden="true"><i /><i /><i /><i /></span>;

interface PanelProps { class?: string; label?: string; children: ComponentChildren }
export function Panel({ class: extra, label, children }: PanelProps): JSX.Element {
  return <section class={`sod-panel${extra ? ` ${extra}` : ""}`} aria-label={label}><Studs />{children}</section>;
}

interface TitleProps { icon?: IconName; title: string; onClose?: (() => void) | undefined; id?: string; children?: ComponentChildren }
export function PanelTitle({ icon, title, onClose, id, children }: TitleProps): JSX.Element {
  const text = useText();
  return (
    <header class="sod-panel-title">
      {icon && <Icon name={icon} />}<h2 id={id}>{title}</h2>{children}
      {onClose && <IconButton icon="cross" size="small" label={text.t("close")} onClick={onClose} />}
    </header>
  );
}
