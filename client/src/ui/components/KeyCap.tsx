import type { ComponentChildren, JSX } from "preact";

export function KeyCap({ children }: { children: ComponentChildren }): JSX.Element {
  return <kbd class="sod-keycap" dir="ltr">{children}</kbd>;
}
