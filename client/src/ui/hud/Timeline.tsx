import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { TICKS_PER_SECOND } from "../../generated/interface";
import { Icon, IconButton, Panel, Slider } from "../components";
import { useHud } from "./context";

/** Jumping makes the simulation play every tick in between, so a drag asks only where it rests. */
const REST_MS = 200;
const STEP = TICKS_PER_SECOND * 5;

/** Moves through a recorded match. */
export function Timeline(): JSX.Element | null {
  const { replay, clock, model, localization: text } = useHud();
  void model.frame.value;
  const [goal, setGoal] = useState<number>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tick = model.view?.tick ?? 0;
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (goal !== undefined && Math.abs(tick - goal) < STEP) setGoal(undefined); }, [tick]);
  if (!replay || !clock) return null;
  const choose = (next: number): void => {
    setGoal(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => replay.seek(next), REST_MS);
  };
  const paused = clock.paused.value;
  const length = Math.max(STEP, replay.ticks);
  return (
    <Panel class="sod-banner sod-timeline" label={text.t("replay.title")}>
      <Icon name="history" />
      <IconButton icon={paused ? "command.play" : "command.pause"} label={text.t(paused ? "speed.resume" : "speed.pause")} onClick={() => clock.setPaused(!paused)} />
      <Slider label={text.t("replay.position")} hideLabel min={0} max={length} step={STEP} value={Math.min(goal ?? tick, length)} format={(at) => text.duration(at / TICKS_PER_SECOND)} onChange={choose} />
      <span class="sod-second sod-number">{text.duration(replay.ticks / TICKS_PER_SECOND)}</span>
    </Panel>
  );
}
