import type { ComponentChildren, JSX } from "preact";
import { useId, useRef } from "preact/hooks";
import { useServices } from "../context";
import type { IconName } from "../icons";
import { Icon } from "./Icon";
import { rove } from "./roving";

export interface Tab<T extends string> { id: T; label: string; icon?: IconName }

interface TabsProps<T extends string> {
  label: string;
  tabs: readonly Tab<T>[];
  value: T;
  onChange: (id: T) => void;
  vertical?: boolean;
  class?: string;
  children: ComponentChildren;
}

/** A tab list with its panel. Arrow keys move in reading direction. */
export function Tabs<T extends string>({ label, tabs, value, onChange, vertical = false, class: extra, children }: TabsProps<T>): JSX.Element {
  const { localization, audio } = useServices();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const choose = (tab: T): void => {
    if (tab !== value) audio.play("tab");
    onChange(tab);
  };
  return (
    <div class={`sod-tabs${vertical ? " is-vertical" : ""}${extra ? ` ${extra}` : ""}`}>
      <div ref={list} role="tablist" aria-label={label} aria-orientation={vertical ? "vertical" : "horizontal"} class="sod-tablist"
        onKeyDown={(event) => {
          const index = rove(event.key, tabs.findIndex((tab) => tab.id === value), tabs.length, localization.direction.peek() === "rtl", vertical);
          if (index === undefined) return;
          event.preventDefault();
          choose(tabs[index]!.id);
          list.current?.querySelectorAll<HTMLElement>("[role=tab]")[index]?.focus();
        }}>
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" id={`${id}-${tab.id}`} aria-selected={tab.id === value} aria-controls={`${id}-panel`} tabIndex={tab.id === value ? 0 : -1} class="sod-tab" onClick={() => choose(tab.id)}>
            {tab.icon && <Icon name={tab.icon} />}<span>{tab.label}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} class="sod-tabpanel">{children}</div>
    </div>
  );
}
