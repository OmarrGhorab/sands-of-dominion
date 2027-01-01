import type { ComponentChildren, JSX } from "preact";
import { useEffect, useId, useRef, useState } from "preact/hooks";
import { useServices } from "../context";
import { Icon } from "./Icon";
import { Layer, usePlacement, type Rect } from "./overlay";
import { rove } from "./roving";

export interface Option<T extends string | number> { value: T; label: string; art?: ComponentChildren }

interface SelectProps<T extends string | number> {
  label: string;
  hideLabel?: boolean;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** A button that opens a list of choices. Follows the ARIA select-only combobox pattern. */
export function Select<T extends string | number>({ label, hideLabel, options, value, onChange }: SelectProps<T>): JSX.Element {
  const { audio } = useServices();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<Rect & { width: number }>();
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  const [active, setActive] = useState(selected);
  const { ref, style } = usePlacement(anchor, "bottom", options);
  const open = !!anchor;

  const show = (): void => {
    const { left, top, right, bottom, width } = button.current!.getBoundingClientRect();
    setActive(selected);
    setAnchor({ left, top, right, bottom, width });
    audio.play("tab");
  };
  const pick = (index: number): void => {
    setAnchor(undefined);
    audio.play("click");
    if (options[index]!.value !== value) onChange(options[index]!.value);
  };
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent): void => {
      if (!ref.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setAnchor(undefined);
    };
    addEventListener("pointerdown", away, true);
    return () => removeEventListener("pointerdown", away, true);
  }, [open]);
  useEffect(() => { ref.current?.querySelectorAll("[role=option]")[active]?.scrollIntoView({ block: "nearest" }); }, [active, open]);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) { event.preventDefault(); show(); }
      return;
    }
    const next = rove(event.key, active, options.length, false, true);
    if (next !== undefined) { event.preventDefault(); setActive(next); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(active); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAnchor(undefined); }
    else if (event.key === "Tab") setAnchor(undefined);
  };
  const current = options[selected];
  return (
    <div class="sod-field">
      {!hideLabel && <span class="sod-field-label" id={`${id}-label`}>{label}</span>}
      <button ref={button} type="button" role="combobox" class="sod-select" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined} aria-label={`${label}: ${current?.label ?? ""}`}
        aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => (open ? setAnchor(undefined) : show())} onKeyDown={onKeyDown}>
        {current?.art}<span>{current?.label}</span><Icon name="up" class="sod-select-arrow" />
      </button>
      {anchor && (
        <Layer>
          <div ref={ref} id={`${id}-list`} role="listbox" aria-label={label} class="sod-listbox" style={{ ...style, minWidth: `${anchor.width}px` }}>
            {options.map((option, index) => (
              <div key={option.value} id={`${id}-${index}`} role="option" aria-selected={index === selected} class={`sod-option${index === active ? " is-active" : ""}`} onPointerEnter={() => setActive(index)} onClick={() => pick(index)}>
                {option.art}<span>{option.label}</span>{index === selected && <Icon name="check" />}
              </div>
            ))}
          </div>
        </Layer>
      )}
    </div>
  );
}

/** A short row of exclusive choices, for three to five options that fit side by side. */
export function Segmented<T extends string | number>({ label, hideLabel, options, value, onChange }: SelectProps<T>): JSX.Element {
  const { localization, audio } = useServices();
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const choose = (next: T): void => { if (next !== value) { audio.play("tick"); onChange(next); } };
  return (
    <div class="sod-field">
      {!hideLabel && <span class="sod-field-label" id={`${id}-label`}>{label}</span>}
      <div ref={row} role="radiogroup" aria-label={label} class="sod-segments"
        onKeyDown={(event) => {
          const index = rove(event.key, options.findIndex((option) => option.value === value), options.length, localization.direction.peek() === "rtl");
          if (index === undefined) return;
          event.preventDefault();
          choose(options[index]!.value);
          row.current?.querySelectorAll<HTMLElement>("[role=radio]")[index]?.focus();
        }}>
        {options.map((option) => (
          <button key={option.value} type="button" role="radio" aria-checked={option.value === value} tabIndex={option.value === value ? 0 : -1} class="sod-segment" onClick={() => choose(option.value)}>{option.art}<span>{option.label}</span></button>
        ))}
      </div>
    </div>
  );
}
