import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { costOf } from "../../../challenge/draft";
import { linkTo, readLink } from "../../../challenge/link";
import type { CastleShelf, OwnCastle } from "../../../challenge/shelf";
import { keepAlone, starterCastle } from "../../../challenge/starter";
import { SIEGE_TICKS } from "../../../challenge/trial";
import { CHALLENGE, LANDS } from "../../../generated/data";
import { TICKS_PER_SECOND } from "../../../generated/interface";
import type { OnlineApi } from "../../../network/contract";
import type { CastleSummary } from "../../../network/online/messages";
import { mapScene } from "../../art/maps";
import { Button, Dialog, Icon, IconButton, Portrait, Segmented, Tabs, TextField } from "../../components";
import { useText } from "../../context";
import { PERSONALITIES } from "../../../generated/data";
import { CastlePlan } from "../../siege/CastlePlan";
import { useAttempt } from "../online/errors";
import { Pending, Problem, useLoaded } from "../online/shared";
import { AttackDialog, type AttackProps } from "./Attack";
import { LinkField, ShareDialog } from "./Share";
import { lordTargets, nameOfCastle, type Target } from "./target";

/** What the screen opens with. */
export type SiegePlace = { attack: Target } | { share: string } | { own: true } | { broken: true };

export interface SiegeProps extends Pick<AttackProps, "online" | "onFight" | "onReplay" | "onTrial"> {
  shelf: CastleShelf;
  first?: SiegePlace | undefined;
  /** Opens the builder on a castle from the shelf, or on a new one. */
  onBuild: (castle: Pick<OwnCastle, "name" | "castle"> & { id?: string }) => void;
  /** Whatever the address led to has been closed. */
  onLeaveLink: () => void;
  onSignIn: () => void;
  onBack: () => void;
}
type Shown = { attack: Target } | { share: string } | "new" | undefined;

/** How long a castle stood in the best attack so far. */
function Score({ of }: { of: CastleSummary }): JSX.Element {
  const text = useText();
  return <span class={of.broken ? "" : "is-good"}>{of.survived >= SIEGE_TICKS ? text.t("siege.never") : text.t("siege.stoodFor", { time: text.duration(of.survived / TICKS_PER_SECOND) })}<small>{text.t("siege.tried", { count: of.attempts })}</small></span>;
}

function Lords({ online, onAttack }: { online: OnlineApi | undefined; onAttack: (target: Target) => void }): JSX.Element {
  const text = useText();
  // Without a server they can be attacked all the same, and only their scores are missing.
  const { value: scores } = useLoaded(async () => online?.castles("lords"));
  return (
    <ul class="sod-castles">
      {lordTargets(text).map((target) => {
        const score = scores?.find(({ code }) => code === target.code);
        return (
          <li key={target.code}>
            <CastlePlan castle={target.castle!} />
            <div class="sod-castle-text"><strong>{target.name}</strong><small class="sod-castle-lord"><span class="sod-account-portrait"><Portrait ruler={PERSONALITIES[target.lord]!} /></span>{text.lord(target.lord)}</small>{score && <Score of={score} />}</div>
            <Button variant="primary" icon="skirmish" onClick={() => onAttack(target)}>{text.t("siege.attack")}</Button>
          </li>
        );
      })}
    </ul>
  );
}

function Board({ online, show, onAttack }: { online: OnlineApi; show: "ranked" | "new"; onAttack: (target: Target) => void }): JSX.Element {
  const text = useText();
  const { value: castles, problem } = useLoaded(() => online.castles(show), show);
  if (!castles) return <Pending problem={problem} />;
  if (!castles.length) return <p class="sod-empty">{text.t(show === "ranked" ? "siege.empty.ranked" : "siege.empty.new")}</p>;
  return (
    <ol class="sod-rooms sod-castle-board">
      {castles.map((one) => (
        <li key={one.code}>
          {one.rank !== null && <b class="sod-number">{text.number(one.rank)}</b>}
          <div><strong><bdi>{nameOfCastle(text, one.name)}</bdi></strong>{one.owner && <small>{text.t("siege.by", { name: one.owner.name })}</small>}</div>
          <Score of={one} /><span>{text.t("siege.record", { held: one.held, breaks: one.breaks })}</span>
          <Button size="small" variant="primary" onClick={() => onAttack({ code: one.code, name: one.name })}>{text.t("siege.attack")}</Button>
        </li>
      ))}
    </ol>
  );
}

function ToBreak({ online, onAttack, onBroken }: { online: OnlineApi | undefined; onAttack: (target: Target) => void; onBroken: () => void }): JSX.Element {
  const text = useText();
  const [show, setShow] = useState<"lords" | "ranked" | "new">("lords");
  const [code, setCode] = useState("");
  const open = async (): Promise<void> => {
    const typed = code.trim();
    if (!typed) return;
    const found = await readLink(typed.includes("castle=") ? typed : `castle=${typed}`);
    if (!found || found === "broken") onBroken(); else onAttack(found);
  };
  return (
    <>
      <div class="sod-board-head">
        <Segmented label={text.t("siege.break")} hideLabel value={show} options={(online ? (["lords", "ranked", "new"] as const) : (["lords"] as const)).map((value) => ({ value, label: text.t(`siege.show.${value}`) }))} onChange={setShow} />
        <div class="sod-join-code"><TextField label={text.t("siege.code")} hideLabel latin placeholder={text.t("siege.code")} value={code} onInput={setCode} onSubmit={() => void open()} /><Button disabled={!code.trim()} onClick={() => void open()}>{text.t("siege.open")}</Button></div>
      </div>
      {show === "lords" || !online ? <><p class="sod-second">{text.t("siege.lords.info", { days: CHALLENGE.days })}</p><Lords online={online} onAttack={onAttack} /></> : <><p class="sod-second">{text.t(`siege.${show}.info`)}</p><Board online={online} show={show} onAttack={onAttack} /></>}
    </>
  );
}

function OwnRow({ one, shelf, onShow, onBuild }: { one: OwnCastle; shelf: CastleShelf; onShow: (shown: Shown) => void; onBuild: SiegeProps["onBuild"] }): JSX.Element {
  const text = useText();
  const [deleting, setDeleting] = useState(false);
  return (
    <li>
      <CastlePlan castle={one.castle} />
      <div class="sod-save-text"><strong><bdi>{one.name}</bdi>{one.code && <em>{text.t("siege.published")}</em>}</strong><small>{text.t(`siege.land.${LANDS[one.castle.land]?.key ?? "sands"}`)} · {text.t("siege.worth", { gold: costOf(one.castle), men: one.castle.men.length })}</small><small>{text.date(one.savedAt)}</small></div>
      <div class="sod-save-actions">
        {deleting ? <><Button size="small" variant="danger" onClick={() => shelf.remove(one.id)}>{text.t("saves.delete")}</Button><Button size="small" onClick={() => setDeleting(false)}>{text.t("cancel")}</Button></> : <>
          <Button size="small" variant="primary" onClick={() => onBuild(one)}>{text.t("siege.build")}</Button>
          <Button size="small" onClick={() => onShow({ attack: { name: one.name, castle: one.castle, own: one.id } })}>{text.t("siege.attack")}</Button>
          <Button size="small" onClick={() => onShow({ share: one.id })}>{text.t("siege.share")}</Button>
          <IconButton size="small" icon="demolish" danger label={text.t("saves.delete")} onClick={() => setDeleting(true)} />
        </>}
      </div>
    </li>
  );
}

/** What stands on the server under this account, wherever it was built. */
function Published({ online, shelf, onAttack }: { online: OnlineApi; shelf: CastleShelf; onAttack: (target: Target) => void }): JSX.Element | null {
  const text = useText();
  const { value: castles, problem, reload } = useLoaded(() => online.myCastles());
  const { busy, problem: refusal, attempt } = useAttempt();
  const [leaving, setLeaving] = useState<string>();
  if (!castles) return problem ? <Problem problem={problem} /> : null;
  if (!castles.length) return null;
  const withdraw = (code: string): void => void attempt(async () => {
    await online.withdrawCastle(code);
    const own = shelf.castles.peek().find((one) => one.code === code);
    if (own) shelf.publish(own.id, undefined);
  }).then(reload);
  return (
    <section>
      <h3>{text.t("siege.onServer")}</h3>
      <Problem problem={refusal} />
      <ul class="sod-rooms sod-castle-board is-own">
        {castles.map((one) => (
          <li key={one.code}>
            {one.rank !== null && <b class="sod-number">{text.number(one.rank)}</b>}
            <div><strong><bdi>{one.name}</bdi></strong><small>{text.t("siege.record", { held: one.held, breaks: one.breaks })}</small></div>
            <Score of={one} />
            <LinkField label={text.t("siege.link")} link={linkTo(one.code)} />
            <Button size="small" onClick={() => onAttack({ code: one.code, name: one.name })}>{text.t("siege.results")}</Button>
            {leaving === one.code ? <><Button size="small" variant="danger" disabled={busy} onClick={() => withdraw(one.code)}>{text.t("siege.withdraw")}</Button><Button size="small" onClick={() => setLeaving(undefined)}>{text.t("cancel")}</Button></> : <IconButton size="small" icon="demolish" danger label={text.t("siege.withdraw")} info={text.t("siege.withdraw.info")} onClick={() => setLeaving(one.code)} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewCastle({ onClose, onBuild }: { onClose: () => void; onBuild: SiegeProps["onBuild"] }): JSX.Element {
  const text = useText();
  const [land, setLand] = useState(0);
  const [name, setName] = useState("");
  const [from, setFrom] = useState<"starter" | "empty">("starter");
  const open = (): void => onBuild({ name: name.trim() || text.t("siege.newName"), castle: from === "starter" ? starterCastle(land) : keepAlone(land) });
  return (
    <Dialog size="medium" icon="plus" title={text.t("siege.new")} onClose={onClose} footer={<><Button onClick={onClose}>{text.t("cancel")}</Button><Button variant="primary" size="large" icon="next" onClick={open}>{text.t("siege.build")}</Button></>}>
      <div class="sod-share">
        <TextField label={text.t("siege.name")} value={name} placeholder={text.t("siege.newName")} maxLength={40} autoFocus onInput={setName} onSubmit={open} />
        <div><span class="sod-field-label">{text.t("siege.land")}</span><div class="sod-maps" role="radiogroup" aria-label={text.t("siege.land")}>
          {LANDS.map(({ key, map }, one) => <button key={key} type="button" role="radio" aria-checked={one === land} class="sod-map-card" onClick={() => setLand(one)}><svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mapScene(map) }} /><span>{text.t(`siege.land.${key}`)}</span></button>)}
        </div></div>
        <Segmented label={text.t("siege.from")} value={from} options={[{ value: "starter", label: text.t("siege.from.starter") }, { value: "empty", label: text.t("siege.from.empty") }]} onChange={setFrom} />
      </div>
    </Dialog>
  );
}

/** "Siege my castle": castles to break, and castles for others to break. */
export function SiegeScreen(props: SiegeProps): JSX.Element {
  const text = useText();
  const { shelf, online, first, onBuild, onFight, onReplay, onTrial, onLeaveLink, onSignIn, onBack } = props;
  const [page, setPage] = useState<"break" | "own">(first && ("own" in first || "share" in first || ("attack" in first && first.attack.own)) ? "own" : "break");
  const [shown, setShown] = useState<Shown>(first && ("attack" in first || "share" in first) ? first : undefined);
  const [broken, setBroken] = useState(first !== undefined && "broken" in first);
  useEffect(() => { if (broken) onLeaveLink(); }, [broken]);
  const close = (): void => { setShown(undefined); onLeaveLink(); };
  const attack = (target: Target): void => { setBroken(false); setShown({ attack: target }); };
  const castles = shelf.castles.value;
  const shared = typeof shown === "object" && "share" in shown ? shelf.find(shown.share) : undefined;
  const account = online?.account.value;
  return (
    <>
      <Dialog size="large" icon="category.siege" title={text.t("siege.title")} onClose={onBack} footer={<><Button onClick={onBack}>{text.t("back")}</Button><Button variant="primary" size="large" icon="plus" onClick={() => setShown("new")}>{text.t("siege.new")}</Button></>}>
        {broken && <p class="sod-alert" role="alert"><Icon name="warning" />{text.t("siege.brokenLink")}</p>}
        <Tabs label={text.t("siege.title")} tabs={[{ id: "break", label: text.t("siege.break"), icon: "skirmish" }, { id: "own", label: text.t("siege.own"), icon: "building.round_tower" }]} value={page} onChange={setPage}>
          {page === "break" ? <ToBreak online={online} onAttack={attack} onBroken={() => setBroken(true)} /> : (
            <div class="sod-saves">
              {!castles.length && <p class="sod-empty">{text.t("siege.none")}</p>}
              <ul class="sod-save-list">{castles.map((one) => <OwnRow key={one.id} one={one} shelf={shelf} onShow={setShown} onBuild={onBuild} />)}</ul>
              {online && account && <Published key={`${account.id} ${castles.map(({ code }) => code).join()}`} online={online} shelf={shelf} onAttack={attack} />}
            </div>
          )}
        </Tabs>
      </Dialog>
      {shown === "new" && <NewCastle onClose={close} onBuild={onBuild} />}
      {typeof shown === "object" && "attack" in shown && <AttackDialog target={shown.attack} online={online} onClose={close} onFight={onFight} onReplay={onReplay} onTrial={onTrial} />}
      {shared && <ShareDialog castle={shared} shelf={shelf} online={online} onClose={close} onSignIn={onSignIn} />}
    </>
  );
}
