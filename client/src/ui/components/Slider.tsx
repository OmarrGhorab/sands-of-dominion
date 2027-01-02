import type { JSX } from "preact";
import { useRef } from "preact/hooks";
import { useServices } from "../context";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** What the value means, for the read-out and for screen readers. */
  format: (value: number) => string;
  onChange: (value: number) => void;
  /** Shows a notch for every step. */
  notches?: boolean;
  hideLabel?: boolean;
}

export function Slider({ label, value, min, max, step, format, onChange, notches, hideLabel }: SliderProps): JSX.Element {
  const { localization, audio } = useServices();
  const track = useRef<HTMLDivElement>(null);
  const rtl = localization.direction.value === "rtl";
  const set = (next: number): void => {
    // The end may lie between two steps, and must still be within reach.
    const snapped = next >= max ? max : Math.min(max, Math.max(min, Math.round((next - min) / step) * step + min));
    const clean = Number(snapped.toFixed(4));
    if (clean === value) return;
    audio.play("tick");
    onChange(clean);
  };
  const fromPointer = (event: PointerEvent): void => {
    const box = track.current!.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    set(min + (rtl ? 1 - share : share) * (max - min));
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const moves: Record<string, number> = { [forward]: value + step, [back]: value - step, ArrowUp: value + step, ArrowDown: value - step, PageUp: value + step * 4, PageDown: value - step * 4, Home: min, End: max };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    set(next);
  };
  const share = (value - min) / (max - min);
  return (
    <div class="sod-slider-row">
      {!hideLabel && <span class="sod-slider-label" aria-hidden="true">{label}</span>}
      <div class="sod-slider" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)} onKeyDown={onKeyDown}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); fromPointer(event); }}
        onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event); }}>
        <div ref={track} class="sod-slider-track">
          <div class="sod-slider-fill" style={{ inlineSize: `${share * 100}%` }} />
          {notches && Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => <i key={i} style={{ insetInlineStart: `${((i * step) / (max - min)) * 100}%` }} />)}
          <div class="sod-slider-knob" style={{ insetInlineStart: `${share * 100}%` }} />
        </div>
      </div>
      <output class="sod-slider-value" aria-hidden="true">{format(value)}</output>
    </div>
  );
}
