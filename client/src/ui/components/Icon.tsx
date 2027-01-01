import type { JSX } from "preact";
import { ICONS, type IconName } from "../icons";

/** An icon from the game's own set. Decorative: the control around it carries the label. `mirror` flips arrows in Arabic. */
export function Icon({ name, mirror, class: extra }: { name: IconName; mirror?: boolean; class?: string }): JSX.Element {
  return <svg class={`sod-icon sod-art${mirror ? " sod-mirror" : ""}${extra ? ` ${extra}` : ""}`} viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
