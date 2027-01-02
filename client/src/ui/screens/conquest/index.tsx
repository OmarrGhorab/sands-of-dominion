import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { Conquest } from "../../../conquest/campaign";
import type { Force, News, WarView } from "../../../conquest/war";
import { CONQUEST, REGIONS } from "../../../generated/conquest";
import { DIFFICULTIES, PERSONALITIES } from "../../../generated/data";
import { ConquestNews, ConquestOutcome } from "../../../generated/interface";
import type { Localization, MessageKey } from "../../../localization";
import { Button, Dialog, Emblem, Icon, IconButton, Panel, PanelTitle, Portrait, ScrollArea, Select, Tooltip, UnitArt } from "../../components";
import { useServices, useText } from "../../context";
import type { IconName } from "../../icons";
import { DIFFICULTY_KEYS } from "../names";
import { CastlePlan } from "./CastlePlan";
import { kindsOf, men, PERSON, useRealms } from "./names";
import { MarchPanel, neighbours, RegionPanel, type Draft } from "./Region";
import { WarMap } from "./WarMap";

const HOME = REGIONS.findIndex(({ key }) => key === CONQUEST.home);

interface ConquestProps { conquest: Conquest; /** The open battle, led by the person. */ onBattle: () => void; onBack: () => void }

/** The war for Arabia: the map, the castle that was chosen, and whatever needs an answer. */
export function ConquestScreen({ conquest, onBattle, onBack }: ConquestProps): JSX.Element {
  const text = useText();
  const { audio } = useServices();
  const view = conquest.view.value;
  const [opened, setOpened] = useState(!!view);
  const [fresh, setFresh] = useState(false);
  const [selected, setSelected] = useState<number | undefined>(() => view?.march?.to ?? view?.news.findLast(({ kind }) => kind === ConquestNews.took || kind === ConquestNews.repelled)?.to ?? HOME);
  const [draft, setDraft] = useState<Draft>();
  const [news, setNews] = useState(() => !!view?.news.length && !view.march);
  /** The battle and the end of the war can be put aside to look at the map. */
  const [aside, setAside] = useState(false);
  useEffect(() => { void conquest.open().finally(() => setOpened(true)); }, [conquest]);

  const targets = useMemo(() => (draft ? neighbours(draft.from) : []), [draft?.from]);
  const pick = (id: number): void => {
    audio.play("click");
    if (draft && targets.includes(id)) { setDraft({ ...draft, to: id }); return; }
    setDraft(undefined);
    setSelected(id);
  };
  /** Whatever the order brought is shown: a battle, or what the lords did. */
  const after = (): void => {
    const now = conquest.view.peek();
    setAside(false);
    setDraft(undefined);
    setNews(!!now?.news.length);
    if (now?.march) setSelected(now.march.to);
  };
  const march = view?.march;
  const over = !!view && view.outcome !== ConquestOutcome.open;
  return (
    <main class="sod-war">
      <WarMap view={view} selected={draft?.from ?? selected} targets={targets} onPick={pick} />
      <header class="sod-panel sod-war-bar">
        <IconButton size="small" icon="back" mirror label={text.t("conquest.back")} onClick={onBack} />
        <h1>{text.t("conquest.title")}</h1>
        {view && <WarFacts view={view} />}
        {view && <div class="sod-war-actions">
          <IconButton size="small" icon="history" label={text.t("conquest.news")} toggle active={news} onClick={() => setNews(!news)} />
          <IconButton size="small" icon="restart" label={text.t("conquest.new")} onClick={() => setFresh(true)} />
          {over ? <Button variant="primary" onClick={() => setFresh(true)}>{text.t("conquest.new")}</Button>
            : march ? <Button variant="primary" icon="skirmish" onClick={() => setAside(false)}>{text.t("conquest.toBattle")}</Button>
              : <Button variant="primary" icon="hourglass" onClick={() => { conquest.endTurn(); after(); }}>{text.t("conquest.endTurn")}</Button>}
        </div>}
      </header>
      {view && news && <NewsPanel view={view} onPick={pick} onClose={() => setNews(false)} />}
      {view && (draft ? <MarchPanel conquest={conquest} view={view} draft={draft} onChange={setDraft} onDone={() => { setDraft(undefined); after(); }} />
        : selected !== undefined && <RegionPanel key={selected} conquest={conquest} view={view} id={selected} busy={over || !!march} onPick={setSelected} onMarch={(from, to) => setDraft({ from, ...(to === undefined ? {} : { to }), force: view.regions[from]!.ready })} onClose={() => setSelected(undefined)} />)}
      {march && !over && !aside && <BattleDialog conquest={conquest} view={view} onLead={onBattle} onDone={after} onAside={() => setAside(true)} />}
      {over && !aside && !fresh && <EndDialog view={view} onNew={() => setFresh(true)} onLook={() => setAside(true)} />}
      {opened && (!view || fresh) && <BeginDialog conquest={conquest} again={!!view && !over} onBack={view ? () => setFresh(false) : onBack} onDone={() => { setFresh(false); setSelected(HOME); after(); }} />}
    </main>
  );
}

function WarFacts({ view }: { view: WarView }): JSX.Element {
  const text = useText();
  const facts: { icon: IconName; label: string; value: string; change?: number; info?: string }[] = [
    { icon: "hourglass", label: text.t("conquest.turn", { turn: view.turn }), value: "" },
    { icon: "good.gold", label: text.t("conquest.gold"), value: text.number(view.gold), change: view.incomeGold - view.upkeep, info: text.t("conquest.gold.info", { income: text.signed(view.incomeGold), upkeep: text.signed(-view.upkeep) }) },
    { icon: "good.stone", label: text.t("conquest.stone"), value: text.number(view.stone), change: view.incomeStone, info: text.t("conquest.stone.info", { income: text.signed(view.incomeStone) }) },
    { icon: "building.keep", label: text.t("conquest.held", { held: view.held, needed: view.needed }), value: "", info: text.t("conquest.held.info", { needed: view.needed }) },
  ];
  return (
    <ul class="sod-war-facts">
      {facts.map(({ icon, label, value, change, info }) => {
        const fact = <span class="sod-number" tabIndex={info ? 0 : undefined}><Icon name={icon} /><span class={value ? "sod-hidden" : ""}>{label} </span>{value && <strong>{value}</strong>}{change !== undefined && <small class={change < 0 ? "is-bad" : "is-good"}>{text.signed(change)}</small>}</span>;
        return <li key={icon}>{info ? <Tooltip content={() => <><p><strong>{label}</strong></p><p class="sod-second">{info}</p></>}>{fact}</Tooltip> : fact}</li>;
      })}
    </ul>
  );
}

function tell(text: Localization, { kind, realm, to, other }: News, nameOf: (realm: number) => string): string | undefined {
  const about = { who: nameOf(realm), to: text.region(to), other: nameOf(other) };
  const who = (mine: MessageKey, atMe: MessageKey, rest: MessageKey): string => text.t(realm === PERSON ? mine : other === PERSON ? atMe : rest, about);
  switch (kind) {
    case ConquestNews.took: return who("conquest.news.youTook", "conquest.news.tookYours", "conquest.news.took");
    case ConquestNews.repelled: return who("conquest.news.youRepelled", "conquest.news.repelledYours", "conquest.news.repelled");
    case ConquestNews.realmFell: return text.t("conquest.news.fell", about);
    case ConquestNews.deserted: return realm === PERSON ? text.t("conquest.news.youDeserted", { count: other }) : text.t("conquest.news.deserted", about);
    // The end of the war has a window of its own.
    default: return undefined;
  }
}

function NewsPanel({ view, onPick, onClose }: { view: WarView; onPick: (region: number) => void; onClose: () => void }): JSX.Element {
  const text = useText();
  const { nameOf, personalityOf } = useRealms(view);
  const told = view.news.flatMap((one) => { const line = tell(text, one, nameOf); return line ? [{ one, line }] : []; });
  return (
    <Panel class="sod-war-news" label={text.t("conquest.news")}>
      <PanelTitle icon="history" title={text.t("conquest.news")} onClose={onClose} />
      <ScrollArea class="sod-war-body" label={text.t("conquest.news")}>
        {told.length === 0 && <p class="sod-second">{text.t("conquest.news.none")}</p>}
        <ul role="log">
          {told.map(({ one, line }, i) => {
            const placed = one.kind === ConquestNews.took || one.kind === ConquestNews.repelled;
            const inner = <><Emblem seat={one.realm} personality={personalityOf(one.realm)} /><span>{line}</span></>;
            return <li key={i}>{placed ? <button type="button" onClick={() => onPick(one.to)}>{inner}</button> : <div>{inner}</div>}</li>;
          })}
        </ul>
      </ScrollArea>
    </Panel>
  );
}

/** How the battle looks to the person's side: own strength in percent of the other side's. */
const HOPES: readonly (readonly [from: number, key: MessageKey])[] = [[130, "conquest.odds.sure"], [112, "conquest.odds.good"], [89, "conquest.odds.even"], [60, "conquest.odds.bad"], [0, "conquest.odds.none"]];

function BattleDialog({ conquest, view, onLead, onDone, onAside }: { conquest: Conquest; view: WarView; onLead: () => void; onDone: () => void; onAside: () => void }): JSX.Element {
  const text = useText();
  const { personalityOf } = useRealms(view);
  const { from, to, attacker, odds, force } = view.march!;
  const attack = attacker === PERSON, home = view.regions[to]!;
  const enemy = personalityOf(attack ? home.owner : attacker)!;
  const garrison = home.ready.map((count, kind) => count + home.tired[kind]!);
  const pieces = useMemo(() => conquest.castle(to), [view]);
  const strength = attack ? odds : 10_000 / Math.max(1, odds);
  const hope = HOPES.find(([least]) => strength >= least)![1];
  const about = { region: text.region(to), from: text.region(from), lord: text.lord(enemy) };
  const side = (name: string, seat: number, personality: number | undefined, troops: Force): JSX.Element => (
    <section class="sod-war-side">
      <h3><Emblem seat={seat} personality={personality} />{name}<small class="sod-number">{text.number(men(troops))}</small></h3>
      <div class="sod-lord-portrait"><Portrait ruler={personality === undefined ? "player" : PERSONALITIES[personality]!} /></div>
      <ul class="sod-force">{kindsOf(troops).map((kind) => <li key={kind}><UnitArt kind={kind} /><span class="sod-hidden">{text.unit(kind)} </span><b class="sod-number">{text.number(troops[kind]!)}</b></li>)}</ul>
    </section>
  );
  return (
    <Dialog size="large" icon="skirmish" title={text.t(attack ? "conquest.battle.attack" : "conquest.battle.defend", about)} onClose={onAside} footer={<>
      {attack && <Button icon="leave" onClick={() => { conquest.callOff(); onDone(); }}>{text.t("conquest.battle.callOff")}</Button>}
      <Button icon="hourglass" onClick={() => { conquest.delegate(); onDone(); }}>{text.t("conquest.battle.delegate")}</Button>
      <Button variant="primary" size="large" icon="army" autoFocus onClick={onLead}>{text.t("conquest.battle.lead")}</Button></>}>
      <p class="sod-results-lead">{text.t(attack ? "conquest.battle.attack.info" : "conquest.battle.defend.info", about)}</p>
      <div class="sod-war-battle">
        {side(text.t("conquest.you"), PERSON, undefined, attack ? force : garrison)}
        <div class="sod-war-prize"><CastlePlan pieces={pieces} standing={home.standing} /><p>{home.standing === 100 ? text.t("conquest.castle.whole") : text.t("conquest.castle.damaged", { standing: text.percent(home.standing) })}</p></div>
        {side(text.lord(enemy), attack ? home.owner : attacker, enemy, attack ? garrison : force)}
      </div>
      <div class="sod-war-odds"><strong>{text.t("conquest.battle.odds")}</strong><div class="sod-war-scale" aria-hidden="true"><span style={{ inlineSize: `${Math.max(4, Math.min(96, (strength / (strength + 100)) * 100))}%` }} /></div><p>{text.t(hope)}</p></div>
    </Dialog>
  );
}

function EndDialog({ view, onNew, onLook }: { view: WarView; onNew: () => void; onLook: () => void }): JSX.Element {
  const text = useText();
  const { audio } = useServices();
  const won = view.outcome === ConquestOutcome.won;
  useEffect(() => { audio.setMood(won ? "victory" : "defeat"); return () => audio.setMood("title"); }, [won]);
  return (
    <Dialog icon={won ? "crown" : "casualties"} title={text.t(won ? "conquest.won" : "conquest.over")} onClose={onLook} footer={<><Button icon="eye" onClick={onLook}>{text.t("conquest.look")}</Button><Button variant="primary" autoFocus onClick={onNew}>{text.t("conquest.new")}</Button></>}>
      <p class="sod-results-lead">{won ? text.t("conquest.won.info", { held: view.held, turn: view.turn }) : text.t("conquest.over.info", { turn: view.turn })}</p>
    </Dialog>
  );
}

function BeginDialog({ conquest, again, onBack, onDone }: { conquest: Conquest; /** A war goes on that would be forgotten. */ again: boolean; onBack: () => void; onDone: () => void }): JSX.Element {
  const text = useText();
  const [difficulty, setDifficulty] = useState(DIFFICULTIES.indexOf("normal"));
  const [waiting, setWaiting] = useState(false);
  const begin = (): void => {
    if (waiting) return;
    setWaiting(true);
    void conquest.begin(difficulty, PERSONALITIES.filter((_, lord) => lord < 6).map(() => 0)).then(onDone).finally(() => setWaiting(false));
  };
  return (
    <Dialog icon="crown" title={text.t("conquest.title")} onClose={onBack} footer={<><Button onClick={onBack}>{text.t("back")}</Button><Button variant="primary" size="large" icon="army" autoFocus disabled={waiting} onClick={begin}>{text.t("conquest.begin")}</Button></>}>
      <div class="sod-war-begin">
        {conquest.lost.value && <p class="sod-alert" role="alert"><Icon name="warning" />{text.t("conquest.lost")}</p>}
        <p>{text.t("conquest.intro", { home: text.region(HOME) })}</p>
        <p>{text.t("conquest.intro.goal", { needed: CONQUEST.to_win, count: REGIONS.length })}</p>
        <p class="sod-second">{text.t("conquest.intro.hint")}</p>
        <Select label={text.t("conquest.difficulty")} value={difficulty} options={DIFFICULTY_KEYS.map((key, id) => ({ value: id, label: text.t(key) }))} onChange={setDifficulty} />
        {again && <p class="sod-alert"><Icon name="warning" />{text.t("conquest.new.info")}</p>}
      </div>
    </Dialog>
  );
}
