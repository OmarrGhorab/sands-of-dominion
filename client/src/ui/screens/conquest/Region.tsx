import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { Conquest } from "../../../conquest/campaign";
import type { Force, WarView } from "../../../conquest/war";
import { REGIONS } from "../../../generated/conquest";
import { PERSONALITIES, UNITS } from "../../../generated/data";
import { Reject } from "../../../generated/interface";
import { Button, Emblem, Icon, Panel, PanelTitle, Portrait, ProgressBar, ScrollArea, Slider, Tooltip, UnitArt } from "../../components";
import { useText } from "../../context";
import { CastlePlan } from "./CastlePlan";
import { kindsOf, men, PERSON, reasonKey, useRealms } from "./names";

export const neighbours = (region: number): number[] => REGIONS[region]!.near.map((key) => REGIONS.findIndex((def) => def.key === key));
/** An army that is being put together. */
export interface Draft { from: number; to?: number; force: Force }
/** Recruits that are hired with one click. */
const BATCHES = [1, 5] as const;

interface RegionProps { conquest: Conquest; view: WarView; id: number; /** While a battle waits, nothing else can be ordered. */ busy: boolean; onMarch: (from: number, to?: number) => void; onPick: (region: number) => void; onClose: () => void }

export function RegionPanel({ conquest, view, id, busy, onMarch, onPick, onClose }: RegionProps): JSX.Element {
  const text = useText();
  const { nameOf, personalityOf } = useRealms(view);
  const region = view.regions[id]!, mine = region.owner === PERSON, lord = personalityOf(region.owner);
  const pieces = useMemo(() => conquest.castle(id), [view, id]);
  const [refused, setRefused] = useState<number>();
  const order = (reason: number): void => setRefused(reason === Reject.ok ? undefined : reason);
  const broken = region.repairGold > 0 || region.repairStone > 0;
  const troops = kindsOf(region.ready, region.tired, mine ? region.trains.map(Number) : []);
  const ready = men(region.ready);
  const bases = neighbours(id).filter((near) => view.regions[near]!.owner === PERSON);
  return (
    <Panel class="sod-war-panel" label={text.region(id)}>
      <PanelTitle icon="building.keep" title={text.region(id)} onClose={onClose}>{REGIONS[id]!.capital && <span class="sod-war-capital"><Icon name="crown" />{text.t("conquest.capital")}</span>}</PanelTitle>
      <ScrollArea class="sod-war-body" label={text.region(id)}>
        <div class="sod-war-owner">
          <div class="sod-opponent-portrait"><Portrait ruler={lord === undefined ? "player" : PERSONALITIES[lord]!} /></div>
          <div>
            <strong><Emblem seat={region.owner} personality={lord} />{nameOf(region.owner)}</strong>
            {lord === undefined ? <p class="sod-second">{text.t("lord.player")}</p> : <><p class="sod-second">{text.lordInfo(lord)}</p><div class="sod-war-anger"><span>{text.t("conquest.anger")}</span><ProgressBar thin tone="danger" label={text.t("conquest.anger")} value={view.realms[region.owner]!.ire} max={100} /></div></>}
          </div>
        </div>
        <section>
          <h3>{text.t("conquest.castle")}</h3>
          <div class="sod-war-castle">
            <CastlePlan pieces={pieces} standing={region.standing} />
            <div>
              <p>{broken ? text.t("conquest.castle.damaged", { standing: text.percent(region.standing) }) : text.t("conquest.castle.whole")}</p>
              <ProgressBar thin label={text.t("conquest.castle")} value={region.standing} max={100} />
              <p class="sod-second">{text.t("conquest.yield", { gold: region.gold, stone: region.stone })}</p>
              {mine && broken && <Button size="small" icon="technology.masonry" disabled={busy} hint={text.t("conquest.repair.info", { gold: region.repairGold, stone: region.repairStone })} onClick={() => order(conquest.repair(id))}>{text.t("conquest.repair")} <Price gold={region.repairGold} stone={region.repairStone} /></Button>}
            </div>
          </div>
        </section>
        <section>
          <h3>{text.t("conquest.garrison")}<small>{mine ? text.t("conquest.recruits", { count: region.recruits }) : text.t("conquest.men", { count: ready + men(region.tired) })}</small></h3>
          {troops.length === 0 && <p class="sod-second">{text.t("conquest.garrison.empty")}</p>}
          <ul class={`sod-troops${mine ? " is-mine" : ""}`}>
            {troops.map((kind) => (
              <li key={kind}>
                <UnitArt kind={kind} />
                <div><strong>{text.unit(kind)}</strong>{mine ? <small>{text.t("conquest.ready", { count: region.ready[kind]! })}{region.tired[kind]! > 0 && <Tooltip content={() => <p>{text.t("conquest.resting.info")}</p>}><span tabIndex={0}> · {text.t("conquest.resting", { count: region.tired[kind]! })}</span></Tooltip>}</small> : <small class="sod-number">{text.number(region.ready[kind]! + region.tired[kind]!)}</small>}</div>
                {mine && region.trains[kind] && <><Price gold={view.prices[kind]!} />{BATCHES.map((count) => { const gold = count * view.prices[kind]!, title = text.t("conquest.recruit", { count, name: text.unit(kind), gold }); return <Button key={count} size="small" hint={title} disabled={busy || region.recruits < count || view.gold < gold} onClick={() => order(conquest.recruit(id, kind, count))}><span class="sod-hidden">{title}</span><span aria-hidden="true">{text.signed(count)}</span></Button>; })}</>}
              </li>
            ))}
          </ul>
        </section>
      </ScrollArea>
      <footer class="sod-war-footer">
        {refused !== undefined && <p class="sod-alert" role="status"><Icon name="warning" />{text.t(reasonKey(refused))}</p>}
        {mine ? <Button variant="primary" icon="army" disabled={busy || ready === 0} hint={ready === 0 ? text.t("conquest.march.nobody") : undefined} onClick={() => onMarch(id)}>{text.t("conquest.march")}</Button>
          : bases.length === 0 ? <p class="sod-second">{text.t("conquest.far")}</p>
            : bases.map((base) => <Button key={base} icon="army" variant={men(view.regions[base]!.ready) > 0 ? "primary" : "secondary"} disabled={busy || men(view.regions[base]!.ready) === 0} hint={men(view.regions[base]!.ready) === 0 ? text.t("conquest.march.nobody") : undefined} onClick={() => { onPick(base); onMarch(base, id); }}>{text.t("conquest.attackFrom", { region: text.region(base) })}</Button>)}
      </footer>
    </Panel>
  );
}

export function Price({ gold, stone }: { gold: number; stone?: number }): JSX.Element {
  const text = useText();
  return <span class="sod-cost">{(gold > 0 || !stone) && <span><Icon name="good.gold" /><span class="sod-hidden">{text.t("conquest.gold")} </span>{text.number(gold)}</span>}{!!stone && <span><Icon name="good.stone" /><span class="sod-hidden">{text.t("conquest.stone")} </span>{text.number(stone)}</span>}</span>;
}

interface MarchProps { conquest: Conquest; view: WarView; draft: Draft; onChange: (draft: Draft) => void; onDone: () => void }

export function MarchPanel({ conquest, view, draft, onChange, onDone }: MarchProps): JSX.Element {
  const text = useText();
  const { nameOf, personalityOf } = useRealms(view);
  const { from, to, force } = draft;
  const { ready } = view.regions[from]!;
  const [refused, setRefused] = useState<number>();
  const friendly = to !== undefined && view.regions[to]!.owner === PERSON;
  const go = (): void => {
    const reason = conquest.march(from, to!, force);
    if (reason === Reject.ok) onDone(); else setRefused(reason);
  };
  return (
    <Panel class="sod-war-panel" label={text.t("conquest.march.title", { region: text.region(from) })}>
      <PanelTitle icon="army" title={text.t("conquest.march.title", { region: text.region(from) })} onClose={onDone} />
      <ScrollArea class="sod-war-body" label={text.t("conquest.march")}>
        <section>
          <h3 id="sod-march-to">{text.t("conquest.march.to")}</h3>
          <div class="sod-war-targets" role="radiogroup" aria-labelledby="sod-march-to">
            {neighbours(from).map((near) => {
              const { owner, ready: there, tired, standing } = view.regions[near]!;
              return <button key={near} type="button" role="radio" aria-checked={near === to} class="sod-mission" onClick={() => onChange({ ...draft, to: near })}><Emblem seat={owner} personality={personalityOf(owner)} /><span><strong>{text.region(near)}</strong><small class="sod-second">{nameOf(owner)}</small></span><small class="sod-second">{text.t("conquest.men", { count: men(there) + men(tired) })}<br />{text.percent(standing)}</small></button>;
            })}
          </div>
        </section>
        <section>
          <h3>{text.t("conquest.march.who")}<small class="sod-number">{text.t("resource.of", { have: men(force), limit: men(ready) })}</small></h3>
          <div class="sod-war-choice"><Button size="small" onClick={() => onChange({ ...draft, force: ready })}>{text.t("conquest.march.all")}</Button><Button size="small" onClick={() => onChange({ ...draft, force: UNITS.map(() => 0) })}>{text.t("conquest.march.none")}</Button></div>
          {kindsOf(ready).map((kind) => <div key={kind} class="sod-war-who"><UnitArt kind={kind} /><Slider label={text.unit(kind)} value={force[kind]!} min={0} max={ready[kind]!} step={1} format={(value) => text.number(value)} onChange={(count) => onChange({ ...draft, force: force.map((old, k) => (k === kind ? count : old)) })} /></div>)}
        </section>
      </ScrollArea>
      <footer class="sod-war-footer">
        {refused !== undefined && <p class="sod-alert" role="status"><Icon name="warning" />{text.t(reasonKey(refused))}</p>}
        <Button onClick={onDone}>{text.t("cancel")}</Button>
        <Button variant="primary" icon={friendly ? "army" : "skirmish"} disabled={to === undefined || men(force) === 0} onClick={go}>{to === undefined ? text.t("conquest.march.choose") : text.t(friendly ? "conquest.march.move" : "conquest.march.attack", { region: text.region(to) })}</Button>
      </footer>
    </Panel>
  );
}
