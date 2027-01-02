import type { ComponentChildren, JSX } from "preact";
import { officeOf, otherOffice } from "../../game/offices";
import { chordLabel } from "../../input/bindings";
import { Icon, IconButton, Panel } from "../components";
import { OFFICE_ICONS } from "../screens/names";
import { CALLS, callsOf } from "./calls";
import { useHud } from "./context";

interface Task { /** A command, such as `Command.recruit`. */ command: number; /** The building it is about, for commands that depend on it. */ kind?: number }

/** Says that the other ruler of this castle decides about something. Nothing while that is not so. */
export function Theirs({ command, kind }: Task): JSX.Element | null {
  const { model, castle, localization: text } = useHud();
  const office = officeOf(command, kind);
  if (!castle || !office || model.may(command, kind)) return null;
  return <p class="sod-theirs"><Icon name={OFFICE_ICONS[office]} />{text.t(`office.theirs.${office}`, { name: castle.partner.name })}</p>;
}

/** Controls for a task. What belongs to the other ruler stays in sight, but out of reach. */
export function Reserved({ command, kind, children }: Task & { children: ComponentChildren }): JSX.Element {
  const { model } = useHud();
  if (model.may(command, kind)) return <>{children}</>;
  return <div class="sod-reserved"><Theirs command={command} {...(kind !== undefined && { kind })} /><div inert>{children}</div></div>;
}

/** Who rules what in a shared castle, and what the two have to tell each other. */
export function Rulers(): JSX.Element | null {
  const { model, castle, online, input, settings, call, localization: text } = useHud();
  if (!castle) return null;
  const { office, partner } = castle;
  const alone = !model.office.value;
  const left = online?.matchState.value?.left.includes(partner.id);
  return (
    <Panel class="sod-rulers">
      <span><Icon name={OFFICE_ICONS[office]} />{text.t(alone ? "office.alone" : `office.you.${office}`)}</span>
      <span class={alone ? "is-warning" : "sod-second"}><Icon name={OFFICE_ICONS[otherOffice(office)]} />{text.t(alone ? (left ? "office.left" : "office.away") : `office.other.${otherOffice(office)}`, { name: partner.name })}</span>
      {!alone && (
        <div class="sod-calls" role="group" aria-label={text.t("call.title", { name: partner.name })}>
          {callsOf(office).map((one) => (
            <IconButton key={one} size="small" icon={CALLS[one].icon} label={text.t(`call.${one}`)} info={text.t("call.title", { name: partner.name })} keys={one === "look" ? chordLabel(settings.signal.value.bindings.showPlace[0]) : undefined}
              onClick={() => { if (CALLS[one].sign) input.aim({ order: "call", call: one }); else call(one); }} />
          ))}
        </div>
      )}
    </Panel>
  );
}
