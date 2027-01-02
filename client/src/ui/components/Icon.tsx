import type { JSX } from "preact";
import { ICONS, PICTURES, type IconName } from "../icons";

/** A sign or a small picture from the game's own set. Decorative: the control around it carries the label. `mirror` flips arrows in Arabic. */
export function Icon({ name, mirror, class: extra }: { name: IconName; mirror?: boolean; class?: string }): JSX.Element {
  const more = `${mirror ? " sod-mirror" : ""}${extra ? ` ${extra}` : ""}`;
  const picture = PICTURES[name];
  if (picture) return <img class={`sod-icon sod-picture${more}`} src={`/${picture}.webp`} alt="" decoding="async" draggable={false} />;
  return <svg class={`sod-icon sod-art${more}`} viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name]! }} />;
}
