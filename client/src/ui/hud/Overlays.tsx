import { useSignal } from "@preact/signals";
import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { rulerOf } from "../../audio/speech";
import { BUILDINGS, PERSONALITIES } from "../../generated/data";
import { Controller, Reject } from "../../generated/interface";
import type { PlayerInfo } from "../../input/model";
import { commands } from "../../input/orders";
import { chordLabel } from "../../input/bindings";
import type { MessageKey } from "../../localization";
import { SPEECH, SPOKEN, type SpeechId } from "../../localization/speech";
import { Button, CostLine, Dialog, Emblem, Icon, IconButton, KeyCap, OrderArt, Panel, Portrait, ScrollArea, Segmented, TextField, Toast } from "../components";
import { Rewards } from "../screens/online/Rewards";
import { SavesView } from "../screens/Saves";
import { SettingsView } from "../screens/Settings";
import { ClipCard } from "./Clip";
import { CLAIM_ICONS, useObjectives } from "./Panels";
import { CALLS } from "./calls";
import { useHud, useMe } from "./context";
import { HINTS } from "./hints";
import { rejectKey } from "./notices";

export function Toasts(): JSX.Element {
  const { notices, renderer, localization: text } = useHud();
  return (
    <div class="sod-toasts" role="log" aria-live="polite" aria-label={text.t("notices.label")}>
      {notices.list.value.map((notice) => <Toast key={notice.id} icon={notice.icon} tone={notice.tone} title={notice.title()} detail={notice.detail?.()} count={notice.count > 1 ? `\u2066×${notice.count}\u2069` : undefined}
        onClick={notice.place && (() => { renderer.camera.moveTo(notice.place!.x, notice.place!.y); notices.dismiss(notice.id); })} />)}
    </div>
  );
}

/** Tells the player what the next click will do, and offers the same steps as buttons for touch. */
export function ModeBanner(): JSX.Element | null {
  const { placement, input, settings, localization: text } = useHud();
  const me = useMe();
  const { bindings } = settings.signal.value;
  const state = placement.state.value;
  const target = input.target.value;
  if (state && me) {
    const def = BUILDINGS[state.kind]!;
    const blocked = state.reason !== Reject.ok;
    const cost = Object.fromEntries(Object.entries(def.cost).map(([good, amount]) => [good, amount * Math.max(1, state.allowed)]));
    return (
      <Panel class="sod-banner">
        <Icon name={`building.${def.key}`} /><strong>{text.building(state.kind)}{state.count > 1 && ` \u2066×${text.number(state.allowed)}\u2069`}</strong>
        {blocked ? <span class="is-bad"><Icon name="missing" />{text.t(rejectKey(state.reason))}</span> : <CostLine cost={cost} stock={me.goods} limit={3} />}
        {state.waiting && <Button size="small" variant="primary" disabled={blocked} onClick={() => void placement.confirm(false)}>{text.t("place.build")}</Button>}
        {def.size[0] !== def.size[1] || !def.drag ? <Button size="small" onClick={() => placement.rotate()}>{text.t("action.rotateBuilding")} <KeyCap>{chordLabel(bindings.rotateBuilding[0])}</KeyCap></Button> : null}
        <Button size="small" onClick={() => placement.cancel()}>{text.t("cancel")} <KeyCap>Esc</KeyCap></Button>
        <small class="sod-second">{text.t(def.drag ? "place.drag" : "place.shift")}</small>
      </Panel>
    );
  }
  if (!target) return null;
  if (target.order === "call") return <Panel class="sod-banner"><Icon name={CALLS[target.call].icon} /><strong>{text.t(`call.${target.call}`)}</strong><span>{text.t("call.place")}</span><Button size="small" onClick={() => input.aim(undefined)}>{text.t("cancel")} <KeyCap>Esc</KeyCap></Button></Panel>;
  return <Panel class="sod-banner"><OrderArt order={target.order} /><strong>{text.t(target.order === "rally" ? "building.rally" : `action.${target.order}`)}</strong><span>{text.t(target.order === "guard" ? "target.building" : "target.ground")}</span><Button size="small" onClick={() => input.aim(undefined)}>{text.t("cancel")} <KeyCap>Esc</KeyCap></Button></Panel>;
}

export function OverlayLegend(): JSX.Element | null {
  const { input, localization: text } = useHud();
  const overlay = input.overlay.value;
  if (overlay === "none") return null;
  return <Panel class="sod-legend"><Icon name="eye" /><strong>{text.t(`overlay.${overlay}`)}</strong><span class="sod-legend-scale" aria-hidden="true" /><small>{text.t("overlay.scale")}</small><IconButton size="small" icon="cross" label={text.t("close")} onClick={() => input.setOverlay("none")} /></Panel>;
}

export function DragBox(): JSX.Element | null {
  const box = useHud().input.dragBox.value;
  return box ? <div class="sod-drag-box" style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` }} /> : null;
}

export function Hints(): JSX.Element | null {
  const hud = useHud();
  const { tutorial, settings, model, renderer, hintStep, localization: text } = hud;
  const home = (hud.home ??= { x: renderer.camera.x, y: renderer.camera.y });
  const step = hintStep.value;
  const next = (): void => { hintStep.value = step + 1; };
  const frame = model.frame.value;
  const on = (tutorial ?? false) && settings.signal.value.hints && !model.spectating;
  useEffect(() => { if (on && HINTS[step]?.done(hud, home)) { hud.audio.play("complete"); next(); } }, [frame, on, step]);
  const hint = HINTS[step];
  if (!on || !hint) return null;
  return (
    <Panel class="sod-hint" label={text.t("hint.title")}>
      <header><Icon name="tutorial" /><strong>{text.t("hint.title")}</strong><small class="sod-number">{text.t("resource.of", { have: step + 1, limit: HINTS.length })}</small></header>
      <p role="status">{text.t(hint.key)}</p>
      <footer><Button size="small" variant="quiet" onClick={() => settings.update({ hints: false })}>{text.t("hint.hide")}</Button><Button size="small" onClick={next}>{text.t(step === HINTS.length - 1 ? "hint.finish" : "hint.next")}</Button></footer>
    </Panel>
  );
}

/**
 * What a ruler or a soldier says. Rulers are always shown, because their face tells who speaks. Soldiers only where the
 * voices are not in the player's language, or captions are on. What the narrator tells already stands on the screen.
 */
export function Speech(): JSX.Element | null {
  const { audio, settings, localization: text } = useHud();
  const id = audio.speaker.saying.value;
  if (!id || !(id in SPEECH) || id.startsWith("narrator.")) return null;
  const line = SPEECH[id as SpeechId][text.language.value];
  const ruler = rulerOf(id);
  if (ruler) return <Panel class="sod-speaker"><Portrait ruler={ruler} /><div><strong>{text.lord(PERSONALITIES.indexOf(ruler))}</strong><p role="status">{line}</p></div></Panel>;
  if (!settings.signal.value.subtitles && text.language.value === SPOKEN) return null;
  return <div class="sod-subtitles"><p>{line}</p></div>;
}

export function Subtitles(): JSX.Element | null {
  const { audio, settings, localization: text } = useHud();
  const list = audio.subtitles.value;
  if (!settings.signal.value.subtitles || !list.length) return null;
  return <div class="sod-subtitles" aria-live="polite">{list.map(({ id, key, side }) => <p key={id}>{side === "left" && <span dir="ltr">‹</span>} {text.t(key)} {side === "right" && <span dir="ltr">›</span>}</p>)}</div>;
}

export function Performance(): JSX.Element | null {
  const { renderer, model, clock, online, showPerformance, localization: text } = useHud();
  void model.frame.value;
  if (!showPerformance.value) return null;
  const load = clock?.load?.value;
  const latency = online?.latency.value;
  const { stats } = renderer;
  const rows: [MessageKey, string][] = [
    ["perf.backend", stats.backend === "webgpu" ? "WebGPU" : "WebGL 2"], ["perf.fps", text.number(Math.round(stats.fps))], ["perf.frame", `${stats.frameMs.toFixed(1)} ms`], ["perf.draws", text.number(stats.drawCalls)],
    ["perf.triangles", text.number(stats.triangles)], ["perf.units", text.number(stats.units)], ["perf.buildings", text.number(stats.buildings)], ["perf.tick", text.number(model.view?.tick ?? 0)], ["perf.view", `${((model.view?.words.byteLength ?? 0) / 1024).toFixed(0)} KB`],
    ...(load ? [["perf.rules", `${load.tickMs.toFixed(1)} ms`], ["perf.memory", `${(load.bytes / 2 ** 20).toFixed(0)} MB`]] satisfies [MessageKey, string][] : []),
    ...(latency !== undefined ? [["perf.latency", `${latency} ms`]] satisfies [MessageKey, string][] : []),
  ];
  return <dl class="sod-performance">{rows.map(([label, value]) => <div key={label}><dt>{text.t(label)}</dt><dd dir="ltr">{value}</dd></div>)}</dl>;
}

export function PauseMenu(): JSX.Element | null {
  const { menu, clock, saves, online, model, orders, castle, battle, saveGame, onQuit, onRestart, nameOf, localization: text } = useHud();
  const [confirm, setConfirm] = useState<"quit" | "restart" | "surrender" | "handOver" | "withdraw">();
  const view = menu.value;
  const close = (): void => { menu.value = "closed"; };
  const back = (): void => { menu.value = "pause"; };
  // Time stands still while the menu is open, unless the player had already paused it.
  const wasPaused = useRef(false);
  useEffect(() => {
    if (view === "closed" || !clock) return;
    wasPaused.current = clock.paused.peek();
    clock.setPaused(true);
    return () => { if (!wasPaused.current) clock.setPaused(false); };
  }, [view === "closed"]);
  if (view === "closed") return null;
  // Each window has a key of its own. Without it one would turn into the next, and the focus would be lost on the way.
  if (view === "settings") return <Dialog key={view} size="large" icon="settings" title={text.t("settings.title")} onClose={back}><SettingsView /></Dialog>;
  if ((view === "save" || view === "load") && saves) return <Dialog key={view} size="large" icon={view} title={text.t(view === "save" ? "saves.saveTitle" : "saves.loadTitle")} onClose={back}><SavesView store={saves.store} onLoad={saves.load} {...(view === "save" ? { onSave: saveGame } : {})} /></Dialog>;
  if (confirm) {
    const act = { quit: onQuit, restart: () => onRestart?.(), surrender: () => { close(); void orders.send(commands.surrender()); }, handOver: () => void orders.send(commands.surrender()).then(onQuit), withdraw: () => { battle?.withdraw?.(); onQuit(); } }[confirm];
    const key = confirm === "withdraw" ? "battle.withdraw" : confirm === "quit" && battle ? "battle.quit" : `menu.${confirm}` as const;
    const rival = battle && model.players().find(({ id }) => id !== model.viewer);
    const about = { name: castle?.partner.name ?? "", lord: rival ? nameOf(rival) : "" };
    return <Dialog key={confirm} size="small" icon="warning" title={text.t(key, about)} onClose={() => setConfirm(undefined)} footer={<><Button autoFocus onClick={() => setConfirm(undefined)}>{text.t("cancel")}</Button><Button variant="danger" onClick={() => { setConfirm(undefined); act(); }}>{text.t(key, about)}</Button></>}><p>{text.t(`${key}.info`, about)}</p></Dialog>;
  }
  // The realm goes on with the other ruler. Only the last one can give it up.
  const shared = castle && !online?.matchState.value?.left.includes(castle.partner.id);
  const decided = model.winner !== undefined;
  return (
    <Dialog key="menu" size="small" icon={clock ? "paused" : "settings"} title={text.t(clock ? "menu.paused" : "menu.title")} onClose={close}>
      <div class="sod-menu-list">
        <Button size="large" variant="primary" icon="hourglass" autoFocus onClick={close}>{text.t("menu.resume")}</Button>
        {saves && <><Button size="large" icon="save" onClick={() => { menu.value = "save"; }}>{text.t("menu.save")}</Button><Button size="large" icon="load" onClick={() => { menu.value = "load"; }}>{text.t("menu.load")}</Button></>}
        <Button size="large" icon="settings" onClick={() => { menu.value = "settings"; }}>{text.t("menu.settings")}</Button>
        {/* A battle that has changed the map can't be fought again. */}
        {onRestart && !(battle && decided) && <Button size="large" icon="restart" onClick={() => setConfirm("restart")}>{text.t("menu.restart")}</Button>}
        {online && !model.spectating && !online.matchState.value?.loading && <Button size="large" icon="paused" disabled={online.matchState.value?.votes.includes(model.viewer)} onClick={() => { void online.votePause(!online.matchState.peek()?.paused); close(); }}>{text.t(online.matchState.value?.paused ? "match.resume" : "match.pause")}</Button>}
        {online && !model.spectating && (shared ? <Button size="large" icon="friends" onClick={() => setConfirm("handOver")}>{text.t("menu.handOver", { name: castle!.partner.name })}</Button> : <Button size="large" icon="surrender" onClick={() => setConfirm("surrender")}>{text.t("menu.surrender")}</Button>)}
        {battle?.withdraw && !decided && <Button size="large" icon="surrender" onClick={() => setConfirm("withdraw")}>{text.t("battle.withdraw")}</Button>}
        <Button size="large" icon="leave" onClick={() => { if (battle && decided) onQuit(); else setConfirm("quit"); }}>{text.t(battle ? "battle.quit" : "menu.quit")}</Button>
      </div>
    </Dialog>
  );
}

export function Results(): JSX.Element | null {
  const { model, audio, online, objectives, battle, studio, onQuit, onRestart, onReplay, onAgain, localization: text, nameOf, titleOf } = useHud();
  const me = useMe();
  const closed = useSignal<"fallen" | "ended" | undefined>(undefined);
  const decided = model.winner !== undefined;
  // The server also ends matches that nobody won in the world itself, by time or because everybody left.
  const result = online?.matchOver.value?.result;
  // Whoever falls early learns at once what the match brought, while the others fight on.
  const settled = online?.settled.value;
  const mine = result?.players.find(({ slot }) => slot === model.viewer) ?? settled?.result;
  const won = mine ? mine.outcome === "victory" : decided && me?.team === model.winner;
  const over = !!me && (decided || result !== undefined || (!me.alive && !model.spectating));
  useEffect(() => {
    if (!over || model.spectating) return;
    audio.setMood(won ? "victory" : "defeat");
    if (won) audio.play("cheer");
    if (mine?.outcome !== "draw") audio.speaker.announce(won ? "narrator.victory" : me.alive ? "narrator.lost" : "narrator.defeat");
  }, [over]);
  const phase = decided || result ? "ended" : "fallen";
  if (!over || closed.value === phase) return null;
  const standings = model.standings();
  const sides = sidesOf(standings);
  const many = sides > 2 && me.place > 0;
  // Somebody won while enemies still stood, so by land or by gold.
  const unbroken = decided && !objectives && new Set(standings.filter(({ player }) => player.alive).map(({ player }) => player.team)).size > 1;
  const allies = standings.some(({ player }) => player.alive && player.team === me.team && player.id !== me.id);
  const title = model.spectating || mine?.outcome === "draw" ? "results.over" : won ? "results.victory" : "results.defeat";
  return (
    <Dialog size="large" icon={won || model.spectating ? "crown" : "casualties"} title={text.t(title)} footer={<><Button onClick={() => { closed.value = phase; }} icon="eye">{text.t("results.watch")}</Button>{onReplay && <Button icon="history" onClick={onReplay}>{text.t("replay.watch")}</Button>}{onAgain && !model.spectating && <Button icon="skirmish" disabled={!settled && !result} onClick={onAgain}>{text.t("play.again")}</Button>}{onRestart && !battle && <Button icon="restart" onClick={onRestart}>{text.t("menu.restart")}</Button>}<Button variant="primary" autoFocus onClick={onQuit}>{text.t(battle ? "battle.quit" : "results.leave")}</Button></>}>
      <p class="sod-results-lead">{battle ? text.t(battle.past ? "battle.past" : `battle.${won ? "won" : "lost"}.${battle.attack ? "attack" : "defend"}`, { region: text.region(battle.region), lord: nameOf(standings.find(({ player }) => player.id !== me.id)!.player) }) : many && !model.spectating ? text.t("results.place", { place: me.place, count: sides }) : text.t(won && objectives ? "results.goals" : unbroken ? (won ? "results.claim.won" : "results.claim.lost") : `${title}.info`)}</p>
      {settled ? <Rewards settled={settled} /> : online && !model.spectating && !result && <p class="sod-second" role="status">{text.t(allies ? "reward.allies" : "reward.wait")}</p>}
      {/* The server only hands out a match to look back on once it is over for everybody. */}
      {studio && !model.spectating && model.seconds > 60 && (!online || result) && <ClipCard studio={studio} won={won} />}
      <div class="sod-scroll-table" tabIndex={0} role="group" aria-label={text.t("results.table")}>
        <table class="sod-results">
          <thead><tr><th scope="col">{text.t("results.player")}</th>{sides > 2 && <><th scope="col">{text.t("standing.column")}</th><th scope="col">{text.t("standing.conquests")}</th></>}{(["diplomacy.score", "people.population", "people.army", "military.kills", "military.losses", "military.buildingsLost"] as const).map((key) => <th key={key} scope="col">{text.t(key)}</th>)}</tr></thead>
          <tbody>
            {standings.map(({ player, place }) => (
              <tr key={player.id} class={player.id === me.id ? "is-me" : ""}>
                <th scope="row"><Emblem seat={player.id} personality={player.controller === 2 ? player.personality : undefined} /><span>{nameOf(player)}{player.controller === Controller.human && <small>{titleOf(player)}</small>}</span></th>
                {sides > 2 && <><td>{text.number(place)}</td><td>{text.number(player.conquests)}</td></>}
                <td>{text.number(player.score)}</td>
                {/* The engine sends nothing but zeros about a realm that is no ally. */}
                {[player.population, player.army, player.kills, player.losses, player.buildingsLost].map((value, i) => <td key={i}>{player.visible ? text.number(value) : "–"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="sod-second">{text.t("time.played")}: {text.duration(model.seconds)}</p>
    </Dialog>
  );
}

export function MatchChat(): JSX.Element | null {
  const { online, model, castle, localization: text } = useHud();
  const [open, setOpen] = useState(false);
  const [allies, setAllies] = useState(!!castle);
  const [read, setRead] = useState(0);
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLLIElement>(null);
  const messages = online?.chat.value ?? [];
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages.length, open]);
  useEffect(() => { if (open) setRead(messages.length); }, [messages.length, open]);
  if (!online) return null;
  const players = model.players();
  const team = players.find(({ id }) => id === model.viewer)?.team;
  const hasAllies = !!castle || players.some((player) => player.id !== model.viewer && player.team === team && player.controller === Controller.human);
  const send = (): void => { if (draft.trim()) { void online.sendChat(draft.trim(), allies && hasAllies); setDraft(""); } };
  return (
    <div class="sod-chat">
      <IconButton icon="chat" label={text.t("chat.title")} toggle active={open} badge={open ? undefined : Math.max(0, messages.length - read)} onClick={() => setOpen(!open)} />
      {open && <Panel label={text.t("chat.title")}><ScrollArea label={text.t("chat.title")}><ul class="sod-chat-list">{messages.map((message) => <li key={message.id} class={message.system ? "is-system" : ""}>{!message.system && <strong>{message.from}{message.allies && ` (${text.t("chat.allies")})`}</strong>} <bdi>{message.text}</bdi></li>)}<li ref={end} aria-hidden="true" /></ul></ScrollArea>{hasAllies && <Segmented label={text.t("chat.to")} hideLabel value={allies ? "allies" : "everyone"} options={(["everyone", "allies"] as const).map((value) => ({ value, label: text.t(`chat.${value}`) }))} onChange={(value) => setAllies(value === "allies")} />}<TextField label={text.t("chat.write")} hideLabel placeholder={text.t("chat.write")} value={draft} onInput={setDraft} onSubmit={send} maxLength={200} /></Panel>}
    </div>
  );
}

/** Where the player stands and when the weakest falls. */
function Standing({ seconds }: { seconds: number }): JSX.Element | null {
  const { model, panel, localization: text } = useHud();
  const standings = model.standings();
  const mine = standings.find(({ player }) => player.id === model.me()?.id);
  if (!mine) return null;
  const last = mine.player.alive && standings.every(({ player, place }) => !player.alive || place <= mine.place);
  const time = text.duration(seconds);
  return (
    <button type="button" class={`sod-goal${last ? " is-last" : ""}`} onClick={() => { panel.value = "diplomacy"; }}>
      <Icon name={last ? "warning" : "hourglass"} /><span>{text.t(last ? "standing.weakest" : "standing.next", { time })}</span>
      <small class="sod-number">{text.t("standing.place", { place: mine.place, count: sidesOf(standings) })}</small>
    </button>
  );
}
const sidesOf = (standings: readonly { player: PlayerInfo }[]): number => new Set(standings.map(({ player }) => player.team)).size;

export function Goal(): JSX.Element | null {
  const { panel, model, localization: text, nameOf } = useHud();
  const me = useMe();
  const goals = useObjectives();
  const reckoning = model.reckoning;
  // Whoever is about to win matters most.
  const [claim] = model.winner === undefined ? model.claims().filter(({ team }) => team !== undefined).sort((a, b) => a.seconds! - b.seconds!) : [];
  if (claim) {
    const holder = model.players().find(({ alive, team }) => alive && team === claim.team);
    return <button type="button" class={`sod-goal${claim.team === me?.team ? "" : " is-last"}`} onClick={() => { panel.value = "objectives"; }}><Icon name={CLAIM_ICONS[claim.way]} /><span>{text.t("claim.soon", { name: holder ? nameOf(holder) : "", time: text.duration(claim.seconds!) })}</span></button>;
  }
  if (reckoning !== undefined && model.winner === undefined) return <Standing seconds={reckoning} />;
  const next = goals.find((goal) => !goal.done && !goal.failed);
  if (!next) return null;
  return <button type="button" class="sod-goal" onClick={() => { panel.value = "objectives"; }}><Icon name="objectives" /><span class="sod-hidden">{text.t("panel.objectives")} </span><span>{next.text}</span><small class="sod-number">{text.t("resource.of", { have: goals.filter((goal) => goal.done).length, limit: goals.length })}</small></button>;
}
