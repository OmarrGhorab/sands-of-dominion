import type { JSX } from "preact";
import { Button, Icon } from "../components";
import { useHud } from "./context";

/** What holds an online match up, and what everybody can do about it. */
export function MatchStatus(): JSX.Element | null {
  const { online, model, localization: text, nameOf } = useHud();
  const state = online?.matchState.value;
  if (!online) return null;
  const delay = online.delay.value;
  if (model.spectating && delay > 0) return <div class="sod-status"><Icon name="eye" /><span>{text.t("spectate.delay", { time: text.duration(delay) })}</span></div>;
  if (!state || online.matchOver.value) return null;
  const name = (slot: number): string => { const player = model.players().find(({ id }) => id === slot); return player ? nameOf(player) : ""; };
  const voted = state.votes.includes(model.viewer);
  const voting = state.votes.length > 0;
  if (!state.loading && !state.paused && !voting && !state.missing.length) return null;
  return (
    <div class="sod-status" role="status">
      <Icon name={state.paused ? "command.pause" : "hourglass"} />
      <div>
        {state.loading ? <strong>{text.t("match.loading")}</strong> : state.paused && <strong>{text.t("match.paused")}</strong>}
        {state.missing.map(({ slot, seconds }) => <p key={slot}>{text.t("match.missing", { name: name(slot), time: text.duration(seconds) })}</p>)}
        {voting && <p>{text.t(state.paused ? "match.votes.resume" : "match.votes.pause", { have: state.votes.length, limit: state.votes_needed })}</p>}
      </div>
      {!model.spectating && !state.loading && (state.paused || voting) && !voted && <Button size="small" variant="primary" onClick={() => void online.votePause(!state.paused)}>{text.t(state.paused ? "match.resume" : "match.pause")}</Button>}
    </div>
  );
}
