import type { JSX } from "preact";
import { WEATHER_EFFECTS } from "../../generated/data";
import { weatherKey } from "../../game/weather";
import { Icon, Tooltip } from "../components";
import { useHud } from "./context";

/** What the explanation of each needs to know. */
const TERMS = { rain: {}, sandstorm: { percent: WEATHER_EFFECTS.storm_sight_percent }, drought: { percent: WEATHER_EFFECTS.drought_yield_percent } } as const;

/** The weather that changes the fight, now or within a day. Nothing under a clear sky, and nothing where weather is only to look at. */
export function Sky(): JSX.Element | null {
  const { model, localization: text } = useHud();
  void model.frame.value;
  const { forecast } = model;
  const now = weatherKey(model.weather), next = weatherKey(forecast?.weather ?? 0);
  const key = now === "clear" ? next : now;
  if (key === "clear" || !model.plays("weather")) return null;
  const name = text.t(`weather.${key}`), time = forecast && text.duration(forecast.seconds);
  return (
    <Tooltip side="bottom" content={() => <><h3>{name}</h3><p>{text.t(`weather.${key}.info`, TERMS[key])}</p></>}>
      <div class={`sod-sky${now === "clear" ? "" : " is-here"}`} tabIndex={0} role="note">
        <Icon name={key} /><span>{time ? text.t(now === "clear" ? "weather.soon" : "weather.left", { name, time }) : name}</span>
      </div>
    </Tooltip>
  );
}
