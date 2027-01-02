import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { marshal, readyArmy, type Army } from "../../../challenge/castle";
import { inspectCastle, SIEGE_TICKS, type Attack } from "../../../challenge/trial";
import { ARMIES, ARMY_LIMITS, ARMY_PRICES, CHALLENGE, LANDS, UNITS, type ArmyKey } from "../../../generated/data";
import { Reject, TICKS_PER_SECOND } from "../../../generated/interface";
import type { OnlineApi } from "../../../network/contract";
import type { CastleAttack } from "../../../network/online/messages";
import type { Recording, Verdict } from "../../../simulation/protocol";
import { Button, Dialog, Icon, IconButton, ProgressBar, Slider, TextField, UnitArt } from "../../components";
import { useText } from "../../context";
import { CastlePlan, SidePicker, SIDES } from "../../siege/CastlePlan";
import { TrialTable } from "../../siege/TrialTable";
import { isName, NAME_LENGTH } from "../online/Account";
import { useAttempt } from "../online/errors";
import { Pending, Problem, Table, useLoaded } from "../online/shared";
import { nameOfCastle, type Assault, type Target } from "./target";

type Troops = ReadonlyMap<number, number>;
const KINDS = [...ARMY_PRICES].map(([key, price]) => ({ unit: UNITS.findIndex((def) => def.key === key), price }));
const PRICES = new Map(KINDS.map(({ unit, price }) => [unit, price]));
/** More of one kind than anybody sends, and still a slider that can be aimed. */
const MOST = 60;
const costOf = (troops: Troops): number => [...troops].reduce((sum, [unit, count]) => sum + PRICES.get(unit)! * count, 0);
const menOf = (troops: Troops): number => [...troops].reduce((sum, [, count]) => sum + count, 0);
const ready = (key: ArmyKey): Troops => new Map(readyArmy(key, 0).troops);

/** What the player sent last. Whoever attacks again rarely wants to start from nothing. */
let last: { choice: ArmyKey | "own"; troops: Troops; side: number } = { choice: ARMIES[0]!.key, troops: ready(ARMIES[0]!.key), side: 0 };

function Mixer({ troops, onChange }: { troops: Troops; onChange: (troops: Troops) => void }): JSX.Element {
  const text = useText();
  const set = (unit: number, wanted: number): void => {
    const others = new Map([...troops].filter(([kind]) => kind !== unit));
    const room = Math.min(CHALLENGE.armyMen - menOf(others), Math.floor((CHALLENGE.armyGold - costOf(others)) / PRICES.get(unit)!));
    const count = Math.min(wanted, room);
    onChange(count > 0 ? new Map([...others, [unit, count]]) : others);
  };
  return (
    <ul class="sod-mixer">
      {KINDS.map(({ unit, price }) => (
        <li key={unit}><UnitArt kind={unit} /><div><strong>{text.unit(unit)}</strong><small class="sod-number"><Icon name="good.gold" />{text.number(price)}</small></div>
          <Slider label={text.unit(unit)} hideLabel min={0} max={ARMY_LIMITS[unit] || MOST} step={1} value={troops.get(unit) ?? 0} format={(count) => text.number(count)} onChange={(count) => set(unit, count)} /></li>
      ))}
    </ul>
  );
}

const Roster = ({ troops }: { troops: Troops }): JSX.Element => { const text = useText(); return <span class="sod-roster">{marshal([...troops]).map(([unit, count]) => <span key={unit} title={text.unit(unit)}><UnitArt kind={unit} /><b class="sod-number">{text.number(count)}</b></span>)}</span>; };

function Attacks({ rows, mine, onWatch, busy }: { rows: readonly CastleAttack[]; mine: boolean; onWatch: ((id: string) => void) | undefined; busy: boolean }): JSX.Element {
  const text = useText();
  return (
    <Table label={text.t(mine ? "siege.attacks" : "siege.breakers")} head={["siege.attacker", "history.result", "siege.army", "military.losses", "history.when", ...(onWatch ? ["replay.title" as const] : [])]} name="siege.attacker">
      {rows.map((row) => (
        <tr key={row.id}>
          <th scope="row"><bdi>{row.player}</bdi></th><td class={row.fell === mine ? "is-bad" : "is-good"}>{row.fell ? text.t("siege.fell", { time: text.duration(row.ticks / TICKS_PER_SECOND) }) : text.t("siege.held")}</td>
          <td>{text.number(row.men)} · {text.t(SIDES[row.side]!)}</td><td>{text.number(row.lost)}</td><td>{text.date(row.at)}</td>
          {onWatch && <td><IconButton size="small" icon="command.play" disabled={busy} label={text.t("replay.watch")} onClick={() => onWatch(row.id)} /></td>}
        </tr>
      ))}
    </Table>
  );
}

export interface AttackProps {
  target: Target;
  online: OnlineApi | undefined;
  onClose: () => void;
  /** An attack that this computer runs. One on the server begins by itself. */
  onFight: (assault: Assault) => void;
  onReplay: (target: Target & { name: string }, recording: Recording) => void;
  /** Shows an attack by an army of the lords. */
  onTrial: (target: Assault["target"], attack: Attack, verdict: Pick<Verdict, "ticks">) => void;
}

/** A castle and the army that is going to attack it. */
export function AttackDialog({ target, online, onClose, onFight, onReplay, onTrial }: AttackProps): JSX.Element {
  const text = useText();
  const [{ choice, troops, side }, setArmy] = useState(last);
  const [guest, setGuest] = useState("");
  const account = online?.account.value;
  // The builder sees more, so it matters who asks.
  const { value: page, problem } = useLoaded(async () => (online && target.code ? online.castle(target.code) : undefined), `${target.code} ${account?.id}`);
  // A castle that came in a link, or that was built under other rules, could be anything.
  const unknown = target.castle && !target.code ? target.castle : undefined;
  const { value: verdict } = useLoaded(async () => (unknown ? inspectCastle(unknown) : Reject.ok), unknown);
  const { busy, problem: refusal, attempt } = useAttempt();
  const change = (patch: Partial<typeof last>): void => setArmy((old) => (last = { ...old, ...patch }));
  // The garrison of somebody else's castle is a secret, so only the server can lead it.
  const castle = target.castle ?? page?.plan;
  const name = page ? nameOfCastle(text, page.castle.name) : target.name ?? "";
  const counts = !!page && !!account && online?.connection.value === "online";
  const stranger = !!page && !account && !target.castle;
  const left = CHALLENGE.armyGold - costOf(troops), men = menOf(troops);
  const score = page?.castle;
  // Why an attack on a castle of the lords is only for fun.
  const alone = !target.code || !target.castle ? undefined : problem ? "siege.notCounted" as const : page && !account ? "siege.notSigned" as const : undefined;
  const fight = (): void => {
    const army: Army = { side, troops: marshal([...troops]) };
    if (!counts && !stranger) { if (target.castle) onFight({ target: { ...target, name, castle: target.castle }, army }); return; }
    void attempt(async () => { if (stranger) await online!.playAsGuest(guest.trim()); await online!.besiege(target.code!, army); });
  };
  const watch = account ? (id: string): void => void attempt(async () => onReplay({ ...target, name }, await online!.replay(id))) : undefined;
  return (
    <Dialog size="large" icon="skirmish" title={name || text.t("siege.title")} onClose={onClose} footer={<>
      <Problem problem={refusal ?? (verdict ? "siege.refused" : undefined)} />
      {alone && <p class="sod-second">{text.t(alone)}</p>}
      <Button onClick={onClose}>{text.t("back")}</Button>
      <Button variant="primary" size="large" icon="army" disabled={!castle || !men || busy || verdict !== Reject.ok || (!counts && !stranger && !target.castle) || (stranger && !isName(guest))} onClick={fight}>{text.t(busy ? "online.wait" : "siege.attack")}</Button></>}>
      {!castle ? <Pending problem={problem} /> : (
        <div class="sod-siege">
          <section>
            <SidePicker side={side} onChange={(next) => change({ side: next })}><CastlePlan castle={castle} label={text.t("siege.plan")} /></SidePicker>
            <p class="sod-second">{text.t("siege.side.info")}</p>
            <dl class="sod-castle-facts">
              <div><dt>{text.t("siege.land")}</dt><dd>{text.t(`siege.land.${LANDS[castle.land]!.key}`)}</dd></div>
              {score?.owner && <div><dt>{text.t("siege.builder")}</dt><dd><bdi>{score.owner.name}</bdi></dd></div>}
              {score && <div><dt>{text.t("siege.stood")}</dt><dd>{score.survived >= SIEGE_TICKS ? text.t("siege.never") : text.duration(score.survived / TICKS_PER_SECOND)}</dd></div>}
              {score && <div><dt>{text.t("siege.attempts")}</dt><dd>{text.number(score.attempts)}</dd></div>}
            </dl>
          </section>
          <section>
            <h3>{text.t("siege.yourArmy")}</h3>
            <div class="sod-armies" role="radiogroup" aria-label={text.t("siege.yourArmy")}>
              {ARMIES.map(({ key }) => <button key={key} type="button" role="radio" aria-checked={choice === key} class="sod-army-card" onClick={() => change({ choice: key, troops: ready(key) })}><strong>{text.t(`siege.army.${key}`)}</strong><small>{text.t(`siege.army.${key}.info`)}</small><Roster troops={ready(key)} /></button>)}
              <button type="button" role="radio" aria-checked={choice === "own"} class="sod-army-card" onClick={() => change({ choice: "own" })}><strong>{text.t("siege.army.own")}</strong><small>{text.t("siege.army.own.info")}</small>{choice === "own" && <Roster troops={troops} />}</button>
            </div>
            {stranger && <div class="sod-guest"><TextField label={text.t("siege.yourName")} value={guest} maxLength={NAME_LENGTH} onInput={setGuest} onSubmit={() => { if (isName(guest)) fight(); }} /><p class="sod-second">{text.t("siege.yourName.info")}</p></div>}
            {page?.mine && <p class="sod-second">{text.t("siege.ownAttack")}</p>}
          </section>
          {choice === "own" && <section class="is-wide"><div class="sod-purse"><span><Icon name="good.gold" />{text.t("siege.left", { gold: left })}</span><ProgressBar thin label={text.t("siege.purse")} value={left} max={CHALLENGE.armyGold} /><span><Icon name="army" />{text.t("resource.of", { have: men, limit: CHALLENGE.armyMen })}</span></div><Mixer troops={troops} onChange={(next) => change({ troops: next })} /></section>}
          {page && page.breakers.length > 0 && <section class="is-wide"><h3>{text.t("siege.breakers")}</h3><Attacks rows={page.breakers} mine={false} busy={busy} onWatch={page.mine ? watch : undefined} /></section>}
          {page?.mine && <section class="is-wide"><h3>{text.t("siege.attacks")}</h3>{page.attacks.length ? <Attacks rows={page.attacks} mine busy={busy} onWatch={watch} /> : <p class="sod-empty">{text.t("siege.noAttacks")}</p>}</section>}
          {page?.mine && <section class="is-wide"><h3>{text.t("siege.trial")}</h3><TrialTable verdicts={ARMIES.flatMap(({ key }) => SIDES.map((_, at) => page.trial.find((one) => one.army === key && one.side === at)))} onWatch={(attack, verdict) => onTrial({ ...target, name, castle: page.plan }, attack, verdict)} /></section>}
        </div>
      )}
    </Dialog>
  );
}
