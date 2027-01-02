import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { BALANCE, PERSONALITIES } from "../../generated/data";
import { BY_FORCE, ENDS, TERMS, type Ends } from "../../game/ends";
import { hasMechanic, MECHANICS, withMechanic } from "../../game/mechanics";
import { MAX_PLAYERS } from "../../generated/interface";
import { hasHistory } from "../../rivals/memory";
import { mapScene } from "../art/maps";
import { Button, Dialog, Emblem, Feeling, IconButton, Portrait, Segmented, Select, TextField, Toggle } from "../components";
import { useServices, useText } from "../context";
import { DIFFICULTY_KEYS, MAP_KEYS, SIZE_KEYS } from "./names";
import { defaultSetup, isRaider, isSurvival, MAPS, MAX_OPPONENTS, randomSeed, roomFor, SIZES, START_GOODS, type Opponent, type SkirmishSetup } from "./skirmish";

const TEAMS = Array.from({ length: MAX_PLAYERS }, (_, team) => team);

export function MapPicker({ value, onChange }: { value: number; onChange: (map: number) => void }): JSX.Element {
  const text = useText();
  return (
    <div class="sod-maps" role="radiogroup" aria-label={text.t("skirmish.map")}>
      {MAPS.map((map) => (
        <button key={map} type="button" role="radio" aria-checked={map === value} class="sod-map-card" onClick={() => onChange(map)}>
          <svg viewBox="0 0 120 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mapScene(map) }} /><span>{text.t(MAP_KEYS[map]!)}</span>
        </button>
      ))}
    </div>
  );
}

/** How the match can end besides the fall of every other keep. */
export function EndPicker({ value, without, onChange }: { value: Ends; without?: keyof Ends | undefined; onChange: (patch: Partial<Ends>) => void }): JSX.Element {
  const text = useText();
  return <>{ENDS.filter((end) => end !== without).map((end) => <Toggle key={end} label={text.t(`${end}.title`)} info={text.t(`${end}.info`, TERMS[end])} checked={value[end]} onChange={(on) => onChange({ [end]: on })} />)}</>;
}

/** Which of the switchable rules the match has. */
export function MechanicPicker({ value, onChange }: { value: number; onChange: (mechanics: number) => void }): JSX.Element {
  const text = useText();
  return <>{MECHANICS.map((key) => <Toggle key={key} label={text.t(`mechanic.${key}.title`)} info={text.t(`mechanic.${key}.info`)} checked={hasMechanic(value, key)} onChange={(on) => onChange(withMechanic(value, key, on))} />)}</>;
}

function OpponentRow({ one, seat, memory, onChange, onRemove }: { one: Opponent; seat: number; memory: number; onChange: (next: Opponent) => void; onRemove: () => void }): JSX.Element {
  const text = useText();
  return (
    <li class="sod-opponent">
      <div class="sod-opponent-portrait"><Portrait ruler={PERSONALITIES[one.personality]!} /></div>
      <div class="sod-opponent-main">
        <Select label={text.t("skirmish.lord")} hideLabel value={one.personality} options={PERSONALITIES.map((_, id) => ({ value: id, label: text.lord(id), art: <Emblem seat={seat} personality={id} /> }))} onChange={(personality) => onChange({ ...one, personality })} />
        <p class="sod-second">{text.lordInfo(one.personality)}</p>
        {hasHistory(memory) && <Feeling word={memory} />}
      </div>
      <Select label={text.t("skirmish.difficulty")} value={one.difficulty} options={DIFFICULTY_KEYS.map((key, id) => ({ value: id, label: text.t(key) }))} onChange={(difficulty) => onChange({ ...one, difficulty })} />
      <Select label={text.t("skirmish.team")} value={one.team} options={TEAMS.map((team) => ({ value: team, label: text.number(team + 1) }))} onChange={(team) => onChange({ ...one, team })} />
      <IconButton size="small" icon="cross" label={text.t("skirmish.remove", { name: text.lord(one.personality) })} onClick={onRemove} />
    </li>
  );
}

/** Chooses a map and its rulers, for a match or as the beginning of a map of one's own. */
export function SkirmishScreen({ onStart, onBack, editor }: { onStart: (setup: SkirmishSetup) => void; onBack: () => void; editor?: boolean }): JSX.Element {
  const text = useText();
  const { settings } = useServices();
  const { rivals } = settings.signal.value;
  const [forgetting, setForgetting] = useState(false);
  const [setup, setSetup] = useState<SkirmishSetup>(defaultSetup);
  const change = (patch: Partial<SkirmishSetup>): void => setSetup((old) => ({ ...old, ...patch }));
  const { opponents } = setup;
  const allied = opponents.length > 0 && opponents.every((one) => one.team === setup.team);
  const add = (): void => {
    // Somebody new first. With more places than lords they come round again.
    const lords = PERSONALITIES.map((_, id) => id).filter((id) => !isRaider(id));
    const next = lords.find((id) => !opponents.some((one) => one.personality === id)) ?? lords[opponents.length % lords.length]!;
    change({ size: Math.max(setup.size, roomFor(opponents.length + 2)), opponents: [...opponents, { personality: next, difficulty: opponents.at(-1)?.difficulty ?? 2, team: opponents.length + 1 }] });
  };
  const remembering = hasMechanic(setup.mechanics, "grudges") && !isSurvival(setup);
  if (forgetting) {
    const close = (): void => setForgetting(false);
    return <Dialog key="forget" size="small" icon="warning" title={text.t("rivals.forget")} onClose={close} footer={<><Button autoFocus onClick={close}>{text.t("cancel")}</Button><Button variant="danger" onClick={() => { settings.update({ rivals: {} }); close(); }}>{text.t("rivals.forget")}</Button></>}><p>{text.t("rivals.forget.info")}</p></Dialog>;
  }
  return (
    <Dialog key="setup" size="large" icon={editor ? "maps" : "skirmish"} title={text.t(editor ? "maps.new" : "skirmish.title")} onClose={onBack} footer={<>{allied && <p class="sod-alert"><span>{text.t("skirmish.allAllied")}</span></p>}<Button onClick={onBack}>{text.t("back")}</Button><Button variant="primary" size="large" icon={editor ? "next" : "army"} disabled={allied} onClick={() => onStart({ ...setup, seed: setup.seed.trim() || randomSeed() })}>{text.t(editor ? "maps.open" : "skirmish.start")}</Button></>}>
      <div class="sod-setup is-skirmish">
        <section>
          <h3>{text.t("skirmish.map")}</h3>
          <MapPicker value={setup.map} onChange={(map) => change({ map })} />
          <Segmented label={text.t("skirmish.size")} value={setup.size} options={SIZES.map((size) => ({ value: size as number, label: text.t(SIZE_KEYS[size]!) }))} onChange={(size) => change({ size })} />
          <Segmented label={text.t("skirmish.goods")} value={setup.startGoods} options={START_GOODS.map((percent) => ({ value: percent as number, label: text.t(`goods.${percent}`) }))} onChange={(startGoods) => change({ startGoods })} />
          <p class="sod-second">{text.t("skirmish.goods.info", { gold: (BALANCE.start_goods.gold * setup.startGoods) / 100, wood: (BALANCE.start_goods.wood * setup.startGoods) / 100, stone: (BALANCE.start_goods.stone * setup.startGoods) / 100 })}</p>
          <div class="sod-seed"><TextField label={text.t("skirmish.seed")} latin value={setup.seed} maxLength={24} onInput={(seed) => change({ seed })} /><Button onClick={() => change({ seed: randomSeed() })}>{text.t("skirmish.newSeed")}</Button></div>
          <Toggle label={text.t("skirmish.fog")} info={text.t("skirmish.fog.info")} checked={setup.fog} onChange={(fog) => change({ fog })} />
          <MechanicPicker value={setup.mechanics} onChange={(mechanics) => change({ mechanics })} />
          {!editor && !isSurvival(setup) && <EndPicker value={setup} onChange={change} />}
        </section>
        <section>
          {!editor && <Segmented label={text.t("skirmish.kind")} value={isSurvival(setup) ? "survival" : "lords"} options={[{ value: "lords", label: text.t("skirmish.kind.lords") }, { value: "survival", label: text.t("skirmish.kind.survival") }]}
            onChange={(kind) => change({ ...BY_FORCE, opponents: kind === "lords" ? defaultSetup().opponents : [{ personality: PERSONALITIES.findIndex((_, id) => isRaider(id)), difficulty: opponents[0]?.difficulty ?? 2, team: setup.team + 1 }] })} />}
          <h3>{text.t("skirmish.opponents")}<small class="sod-number">{text.t("resource.of", { have: opponents.length, limit: MAX_OPPONENTS })}</small></h3>
          <div class="sod-self"><Emblem seat={0} /><strong>{text.t("lord.player")}</strong><Select label={text.t("skirmish.team")} value={setup.team} options={TEAMS.map((team) => ({ value: team, label: text.number(team + 1) }))} onChange={(team) => change({ team })} /></div>
          <ul class="sod-opponents">{opponents.map((one, i) => <OpponentRow key={i} one={one} seat={i + 1} memory={remembering ? rivals[PERSONALITIES[one.personality]!] ?? 0 : 0} onChange={(next) => change({ opponents: opponents.map((old, j) => (j === i ? next : old)) })} onRemove={() => change({ opponents: opponents.filter((_, j) => j !== i) })} />)}</ul>
          {opponents.length === 0 && <p class="sod-empty">{text.t("skirmish.alone")}</p>}
          {opponents.length < MAX_OPPONENTS && <Button icon="plus" onClick={add}>{text.t("skirmish.add")}</Button>}
          {remembering && Object.keys(rivals).length > 0 && <Button icon="history" onClick={() => setForgetting(true)}>{text.t("rivals.forget")}</Button>}
        </section>
      </div>
    </Dialog>
  );
}
