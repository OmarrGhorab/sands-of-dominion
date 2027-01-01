import type { JSX } from "preact";
import type { IconName } from "../icons";
import { Icon } from "./Icon";

export type ToastTone = "danger" | "warning" | "info" | "good";
export interface ToastProps { icon: IconName; tone: ToastTone; title: string; detail?: string | undefined; count?: string | undefined; onClick?: (() => void) | undefined }

/** A notification. A button when it leads somewhere, plain text when it doesn't. */
export function Toast({ icon, tone, title, detail, count, onClick }: ToastProps): JSX.Element {
  const body = <><span class={`sod-toast-icon is-${tone}`}><Icon name={icon} /></span><span class="sod-toast-text"><strong>{title}{count && <em>{count}</em>}</strong>{detail && <small>{detail}</small>}</span></>;
  return onClick ? <button type="button" class="sod-toast" onClick={onClick}>{body}</button> : <div class="sod-toast">{body}</div>;
}
