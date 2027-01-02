import { signal, type Signal } from "@preact/signals";
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Conquest } from "../../conquest/campaign";
import type { PersonalityKey } from "../../generated/data";
import { TICKS_PER_SECOND } from "../../generated/interface";
import type { Language, Localization } from "../../localization";
import type { OnlineApi } from "../../network/contract";
import type { Recording } from "../../simulation/protocol";
import type { SaveStore } from "../../saves/store";
import { Button, Dialog, Icon, Portrait } from "../components";
import type { Services } from "../context";
import type { IconName } from "../icons";
import { mount } from "../mount";
import { OnlineBanner } from "./online/Banner";
import { Invitations } from "./online/Invitations";
import { OnlineScreen } from "./online/Online";
import { MapsScreen } from "./Maps";
import { SavesView } from "./Saves";
import { ConquestScreen } from "./conquest";
import { SettingsView } from "./Settings";
import { SkirmishScreen } from "./Skirmish";
import { tutorialSetup, type SkirmishSetup } from "./skirmish";

export { configWords, type SkirmishSetup } from "./skirmish";

/** One campaign mission. Text comes with the mission, in both languages. */
export interface Mission { id: string; title: Record<Language, string>; briefing: Record<Language, string>; speaker?: PersonalityKey; /** Missions that must be finished first. */ requires?: readonly string[] }

export interface MenuOptions extends Services {
  saves: SaveStore;
  version: string;
  /** The campaign entry appears once there are missions. */
  missions?: readonly Mission[];
  /** The multiplayer entry appears once there is a server to talk to. */
  online?: OnlineApi;
  onStart: (setup: SkirmishSetup, tutorial: boolean) => void;
  onMission?: (id: string) => void;
  /** Opens the finished castle that shows the whole game at once. */
  onShowcase?: () => void;
  onLoad: (id: string) => void;
  onReplay?: (recording: Recording) => void;
  /** Opens the editor on a new map, or on one from the store. */
  onEdit?: (map: SkirmishSetup | string) => void;
  onPlayMap?: (id: string) => void;
  /** The war for Arabia, and its open battle as a match. */
  conquest?: { war: Conquest; onBattle: () => void };
}
export type Screen = "main" | "skirmish" | "maps" | "newMap" | "campaign" | "conquest" | "load" | "online" | "settings" | "credits";

export function Backdrop(): JSX.Element {
  return <img class="sod-backdrop" src="/menu/view.webp" alt="" draggable={false} />;
}

function Main({ options, go }: { options: MenuOptions; go: (screen: Screen) => void }): JSX.Element {
  const { localization: text, saves, missions, online, settings } = options;
  const [latest, setLatest] = useState<string>();
  useEffect(() => { void saves.list().then((list) => setLatest(list[0]?.id), () => undefined); }, [saves]);
  const entries: { icon: IconName; label: string; act: () => void }[] = [
    ...(latest ? [{ icon: "hourglass" as const, label: text.t("main.continue"), act: () => options.onLoad(latest) }] : []),
    { icon: "skirmish", label: text.t("main.skirmish"), act: () => go("skirmish") },
    ...(missions?.length ? [{ icon: "campaign" as const, label: text.t("main.campaign"), act: () => go("campaign") }] : []),
    ...(options.conquest ? [{ icon: "crown" as const, label: text.t("main.conquest"), act: () => go("conquest") }] : []),
    ...(online ? [{ icon: "online" as const, label: text.t("main.online"), act: () => go("online") }] : []),
    ...(options.onEdit ? [{ icon: "maps" as const, label: text.t("main.maps"), act: () => go("maps") }] : []),
    ...(options.onShowcase ? [{ icon: "showcase" as const, label: text.t("main.showcase"), act: options.onShowcase }] : []),
    { icon: "tutorial", label: text.t("main.tutorial"), act: () => options.onStart(tutorialSetup(), true) },
    { icon: "load", label: text.t("main.load"), act: () => go("load") }, { icon: "settings", label: text.t("main.settings"), act: () => go("settings") }, { icon: "credits", label: text.t("main.credits"), act: () => go("credits") },
  ];
  const other = text.language.value === "en" ? "ar" : "en";
  return (
    <main class="sod-main">
      <div class="sod-title"><h1>{text.t("title")}</h1><p>{text.t("main.tagline")}</p></div>
      <nav aria-label={text.t("main.nav")}><ul>{entries.map(({ icon, label, act }, i) => <li key={icon}><Button size="large" variant={i === 0 ? "primary" : "secondary"} icon={icon} autoFocus={i === 0} onClick={act}>{label}</Button></li>)}</ul></nav>
      <footer><Button variant="quiet" size="small" icon="language" onClick={() => settings.update({ language: other })}><span lang={other}>{other === "ar" ? "العربية" : "English"}</span></Button><small>{text.t("main.version", { version: options.version })}</small></footer>
    </main>
  );
}

function Campaign({ options, onBack }: { options: MenuOptions; onBack: () => void }): JSX.Element {
  const { localization: text, missions = [], saves, onMission, audio } = options;
  const [done, setDone] = useState<ReadonlyMap<string, number | undefined>>(new Map());
  const open = (mission: Mission): boolean => (mission.requires ?? []).every((id) => done.has(id));
  const [chosen, setChosen] = useState(missions[0]?.id);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { void saves.campaignProgress().then((progress) => { setDone(progress); setChosen(missions.find((mission) => !progress.has(mission.id))?.id ?? missions[0]?.id); }, () => undefined).then(() => setLoaded(true)); }, [saves]);
  const language = text.language.value;
  const mission = missions.find((one) => one.id === chosen);
  const best = mission && done.get(mission.id);
  // Not before the progress has loaded, or the first briefing would begin each time and break off.
  useEffect(() => { if (loaded && chosen) audio.speaker.tell(`briefing.${chosen}`); return () => audio.speaker.endStory(); }, [loaded, chosen]);
  return (
    <Dialog size="large" icon="campaign" title={text.t("campaign.title")} onClose={onBack} footer={<><Button onClick={onBack}>{text.t("back")}</Button><Button variant="primary" size="large" icon="command.play" disabled={!mission || !open(mission)} onClick={() => mission && onMission?.(mission.id)}>{text.t("campaign.start")}</Button></>}>
      <div class="sod-campaign">
        <ol class="sod-missions">
          {missions.map((one, i) => <li key={one.id}><button type="button" class="sod-mission" aria-pressed={one.id === chosen} aria-disabled={!open(one) || undefined} onClick={() => { if (open(one)) setChosen(one.id); }}><b class="sod-number">{text.number(i + 1)}</b><span>{one.title[language]}</span><Icon name={done.has(one.id) ? "check" : open(one) ? "next" : "lock"} mirror={!done.has(one.id)} /></button></li>)}
        </ol>
        {mission && <article class="sod-briefing">{mission.speaker && <div class="sod-lord-portrait"><Portrait ruler={mission.speaker} /></div>}<h3>{mission.title[language]}</h3>{mission.briefing[language].split("\n").map((line, i) => <p key={i}>{line}</p>)}{best !== undefined && <p class="sod-second">{text.t("campaign.best", { time: text.duration(best / TICKS_PER_SECOND) })}</p>}</article>}
      </div>
    </Dialog>
  );
}

function Credits({ text, onBack }: { text: Localization; onBack: () => void }): JSX.Element {
  return (
    <Dialog size="medium" icon="credits" title={text.t("credits.title")} onClose={onBack}>
      <div class="sod-credits">
        <section><h3>{text.t("credits.game")}</h3><p>{text.t("credits.game.info")}</p></section>
        <section><h3>{text.t("credits.art")}</h3><p>{text.t("credits.art.info")}</p></section>
        <section><h3>{text.t("credits.sound")}</h3><p>{text.t("credits.sound.info")}</p></section>
        <section><h3>{text.t("credits.fonts")}</h3><ul dir="ltr"><li>Almendra · Ana Sanfelippo</li><li>Alegreya Sans · Juan Pablo del Peral, Huerta Tipográfica</li><li>Aref Ruqaa · Abdullah Aref, Khaled Hosny</li><li>Almarai · Boutros International</li></ul><p class="sod-second">{text.t("credits.fonts.info")}</p></section>
        <section><h3>{text.t("credits.software")}</h3><ul dir="ltr"><li>Blood, Bloodshot</li><li>Three.js</li><li>Preact, Preact Signals</li><li>Mediabunny (MPL 2.0)</li></ul></section>
      </div>
    </Dialog>
  );
}

function MenuRoot({ options, screen }: { options: MenuOptions; screen: Signal<Screen> }): JSX.Element {
  const { localization: text, audio } = options;
  const go = (next: Screen): void => { audio.play(next === "main" ? "close" : "open"); screen.value = next; };
  const back = (): void => go("main");
  const online = options.online && <><OnlineBanner online={options.online} /><Invitations online={options.online} onAccepted={() => go("online")} /></>;
  if (screen.value === "conquest" && options.conquest) return <><ConquestScreen conquest={options.conquest.war} onBattle={options.conquest.onBattle} onBack={back} />{online}</>;
  return (
    <div class="sod-menu-screen">
      <Backdrop /><Main options={options} go={go} />
      {screen.value === "skirmish" && <SkirmishScreen onBack={back} onStart={(setup) => options.onStart(setup, false)} />}
      {screen.value === "maps" && <MapsScreen store={options.saves} online={options.online} onNew={() => go("newMap")} onPlay={(id) => options.onPlayMap?.(id)} onEdit={(id) => options.onEdit?.(id)} onBack={back} />}
      {screen.value === "newMap" && <SkirmishScreen editor onBack={() => go("maps")} onStart={(setup) => options.onEdit?.(setup)} />}
      {screen.value === "campaign" && <Campaign options={options} onBack={back} />}
      {screen.value === "load" && <Dialog size="large" icon="load" title={text.t("saves.loadTitle")} onClose={back}><SavesView store={options.saves} online={options.online} onLoad={options.onLoad} /></Dialog>}
      {screen.value === "settings" && <Dialog size="large" icon="settings" title={text.t("settings.title")} onClose={back}><SettingsView /></Dialog>}
      {screen.value === "credits" && <Credits text={text} onBack={back} />}
      {screen.value === "online" && options.online && <OnlineScreen online={options.online} onBack={back} onReplay={options.onReplay} />}
      {online}
    </div>
  );
}

/** The main menu and every screen behind it. Returns the function that removes it. */
export function createMenu(root: HTMLElement, options: MenuOptions, first: Screen = "main"): () => void {
  options.audio.setMood("title");
  return mount(root, options, <MenuRoot options={options} screen={signal(first)} />);
}
