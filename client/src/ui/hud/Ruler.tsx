import type { JSX } from "preact";
import { PERSONALITIES, RULERS } from "../../generated/data";
import { Command, Controller, RulerState, TICKS_PER_SECOND } from "../../generated/interface";
import { chordLabel } from "../../input/bindings";
import { FULL, type MatchModel, type PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import { Button, Emblem, Icon, IconButton, OrderArt, Portrait, ProgressBar, Segmented, toneOf, Tooltip } from "../components";
import { Theirs } from "./Offices";
import { useHud, useMe } from "./context";

/** In the order of `Power`. */
const ACTIONS = { rally: "powerRally", charge: "powerCharge", stand: "powerStand" } as const;
/** What a captor can ask, in percent of what the prisoner is worth. */
const DEMANDS = [50, 100, 150, 200] as const;

export const faceOf = (player: PlayerInfo): (typeof PERSONALITIES)[number] | "player" => (player.controller === Controller.computer ? PERSONALITIES[player.personality]! : "player");

/** The player's ruler in the corner: how they are, and the three powers with the time until each can be used again. */
export function Throne(): JSX.Element | null {
  const { model, input, settings, localization: text } = useHud();
  const me = useMe();
  if (!me?.alive || me.rulerState === RulerState.none) return null;
  const { bindings } = settings.signal.value;
  const tick = model.view!.tick;
  const unit = model.unit(me.ruler);
  const free = me.rulerState === RulerState.free;
  const state = text.t(free ? "ruler.free" : me.rulerState === RulerState.captive ? "ruler.captive" : "ruler.away");
  const health = free && unit ? unit.hp / FULL : 0;
  return (
    <div class="sod-throne">
      {!model.spectating && model.may(Command.power) && RULERS.powers.map(({ key, cooldown, lasts }, power) => {
        const wait = Math.max(0, me.powerReady[power]! - tick) / TICKS_PER_SECOND;
        const working = free && wait > cooldown - lasts;
        return (
          <div key={key} class={`sod-power${working ? " is-working" : ""}`} style={{ "--wait": working ? 0 : wait / cooldown }}>
            <IconButton icon={<OrderArt order={ACTIONS[key]} />} label={text.t(`action.${ACTIONS[key]}`)} info={free ? text.t(`power.${key}.info`, { reach: RULERS.reach, seconds: lasts, charge: RULERS.charge_damage, shelter: RULERS.stand_shelter }) : state}
              keys={chordLabel(bindings[ACTIONS[key]][0])} showKeys disabled={!free || wait > 0} onClick={() => input.run(ACTIONS[key])} />
            {free && wait > 0 && !working && <b class="sod-number" aria-hidden="true">{text.number(Math.ceil(wait))}</b>}
          </div>
        );
      })}
      <Tooltip content={() => <><h3>{text.t("ruler.own")}</h3><p>{state}</p><p class="sod-second">{text.t("ruler.select")}</p></>}>
        <button type="button" class={`sod-ruler${free ? "" : " is-gone"}`} aria-label={`${text.t("action.selectRuler")}. ${state}`} onClick={() => input.run("selectRuler")}>
          <Portrait ruler={faceOf(me)} />
          {!free && <Icon name={me.rulerState === RulerState.captive ? "lock" : "hourglass"} />}
          <ProgressBar thin label={text.t("unit.health")} value={health} max={1} tone={toneOf(health)} />
        </button>
      </Tooltip>
    </div>
  );
}

/** What a captured ruler costs: the own one to buy back or to free by force, and those the player holds. */
function Prisoner({ prisoner, me }: { prisoner: PlayerInfo; me: PlayerInfo }): JSX.Element {
  const { model, orders, renderer, panel, localization: text, nameOf } = useHud();
  const captor = model.players().find(({ id }) => id === prisoner.captor);
  const where = model.unit(prisoner.ruler);
  const mine = prisoner.captor === me.id;
  const go = where && <Button size="small" variant="quiet" icon="eye" onClick={() => { panel.value = undefined; renderer.camera.moveTo(where.x, where.y); }}>{text.t("ruler.look")}</Button>;
  return (
    <li class={`sod-prisoner${mine ? "" : " is-ours"}`}>
      <div class="sod-prisoner-face"><Portrait ruler={faceOf(prisoner)} />{captor && <Emblem seat={captor.id} personality={captor.controller === Controller.computer ? captor.personality : undefined} />}</div>
      <div class="sod-prisoner-text">
        <strong>{mine ? text.t("ransom.held", { name: nameOf(prisoner) }) : prisoner.id === me.id ? text.t("ransom.own", { name: captor ? nameOf(captor) : "" }) : text.t("ransom.friend", { name: nameOf(prisoner), other: captor ? nameOf(captor) : "" })}</strong>
        <p class="sod-second">{text.t(mine ? "ransom.held.info" : "ransom.own.info", { value: prisoner.ransom })}</p>
        {prisoner.rescue > 0 && <ProgressBar label={text.t(mine ? "ransom.attacked" : "ransom.rescue")} value={prisoner.rescue} max={RULERS.rescue_seconds} tone={mine ? "low" : "action"} />}
      </div>
      {!model.spectating && (!model.may(Command.payRansom) ? <div class="sod-prisoner-actions"><Theirs command={Command.payRansom} />{go}</div> : mine ? (
        <div class="sod-prisoner-actions">
          <Segmented label={text.t("ransom.demand")} value={prisoner.ransomPercent} options={DEMANDS.map((value) => ({ value, label: text.percent(value) }))} onChange={(percent) => void orders.send(commands.setRansom(prisoner.id, percent))} />
          <Button size="small" onClick={() => void orders.send(commands.setRansom(prisoner.id, 0))}>{text.t("ransom.release")}</Button>{go}
        </div>
      ) : (
        <div class="sod-prisoner-actions">
          <Button size="small" variant="primary" icon="good.gold" disabled={me.goods[0]! < prisoner.ransom} hint={me.goods[0]! < prisoner.ransom ? text.t("reject.tooExpensive") : undefined} onClick={() => void orders.send(commands.payRansom(prisoner.id))}>{text.t("ransom.pay", { value: prisoner.ransom })}</Button>{go}
        </div>
      ))}
    </li>
  );
}

/** The price is only told to the two sides it concerns, and to a spectator. */
const captives = (model: MatchModel, me: PlayerInfo): { ours: PlayerInfo[]; held: PlayerInfo[] } => {
  const known = model.players().filter(({ rulerState, ransom }) => rulerState === RulerState.captive && ransom > 0);
  return { ours: known.filter(({ captor, team }) => captor !== me.id && (!model.spectating || team === me.team)), held: known.filter(({ captor }) => captor === me.id) };
};

/** In the bag: every prisoner the player can do something about. */
export function Prisoners({ me }: { me: PlayerInfo }): JSX.Element | null {
  const { model } = useHud();
  const { ours, held } = captives(model, me);
  return ours.length + held.length ? <ul class="sod-prisoners">{[...ours, ...held].map((player) => <Prisoner key={player.id} prisoner={player} me={me} />)}</ul> : null;
}

/** Beside the world: the own side's loss with the way out of it, and a line for each prisoner, which opens the bag. */
export function Ransoms(): JSX.Element | null {
  const { model, panel, localization: text, nameOf } = useHud();
  const me = useMe();
  if (!me?.alive || model.winner !== undefined) return null;
  const { ours, held } = captives(model, me);
  return (
    <>
      {ours.length > 0 && <ul class="sod-prisoners">{ours.map((player) => <Prisoner key={player.id} prisoner={player} me={me} />)}</ul>}
      {held.map((player) => <button key={player.id} type="button" class="sod-goal" onClick={() => { panel.value = "diplomacy"; }}><Icon name="lock" /><span>{text.t("ransom.held", { name: nameOf(player) })}</span><small class="sod-number">{text.number(player.ransom)} <Icon name="good.gold" /></small></button>)}
    </>
  );
}
