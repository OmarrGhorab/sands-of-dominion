import type { JSX } from "preact";

export type Tone = "healthy" | "low" | "danger" | "action";
/** Above half is healthy, above a quarter is low. */
export const toneOf = (share: number): Tone => (share > 0.5 ? "healthy" : share > 0.25 ? "low" : "danger");

interface ProgressBarProps { label: string; value: number; max: number; tone?: Tone; text?: string; thin?: boolean }

export function ProgressBar({ label, value, max, tone, text, thin }: ProgressBarProps): JSX.Element {
  const share = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(Math.max(0, Math.min(value, max)))} aria-valuetext={text} class={`sod-progress is-${tone ?? toneOf(share)}${thin ? " is-thin" : ""}`}><span style={{ inlineSize: `${share * 100}%` }} /></div>;
}
