import type { ComponentChildren, JSX } from "preact";
import { useText } from "../context";
import type { IconName } from "../icons";
import { IconButton } from "./Button";
import { Icon } from "./Icon";

interface PanelProps { class?: string; label?: string; children: ComponentChildren }
export function Panel({ class: extra, label, children }: PanelProps): JSX.Element {
  return <section class={`sod-panel${extra ? ` ${extra}` : ""}`} aria-label={label}>{children}</section>;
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
