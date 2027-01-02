import { sharedBy, type SharedCastle } from "../src/game/offices";
import { signal } from "@preact/signals";
import { EventKind } from "../src/generated/interface";
import { CastleShelf } from "../src/challenge/shelf";
import { LORD_CASTLES } from "../src/generated/castles";
import { SaveStore } from "../src/saves/store";
import { createHud, createMenu, createServices, type Assault, type HudHandle, type Mission, type Objective } from "../src/ui";
import { SPECTATOR } from "../src/input/model";
import { FixtureMatch } from "./match";
import { FixtureOnline } from "./online";
import { Stage } from "./stage";

/**
 * The interface workbench: every screen over hand-written data. `?screen=hud` opens a match, `?screen=skirmish` and the
 * other menu screens open directly. `language`, `scale`, `state=quiet|watch|won|lost`, `reckoning`, `siege`, `castles` (some of one's own), `skirmish` (no mission goals) and `tutorial` adjust it.
 */
const query = new URLSearchParams(location.search);
const root = document.getElementById("interface")!;
const services = createServices(query.has("fresh") ? undefined : localStorage);
/** The last one counts, so that a test can override the quiet it starts from. */
const state = query.getAll("state").at(-1);
const language = query.get("language");
if (language === "ar" || language === "en") services.settings.update({ language });
if (query.has("scale")) services.settings.update({ textScale: Number(query.get("scale")) });
if (query.has("still")) services.settings.update({ reducedMotion: true });
const saves = new SaveStore();
const shelf = new CastleShelf(undefined);
if (query.has("castles")) for (const [i, name] of ["Gate of Winds", "قلعة الصقر"].entries()) shelf.keep(`own${i}`, name, LORD_CASTLES[i * 2]!);

const missions: Mission[] = [
  { id: "sample-1", speaker: "architect", title: { en: "Sample: The dry well", ar: "مثال: البئر الجافة" }, briefing: { en: "The caravans no longer stop here.\nRaise a keep beside the old well and bring water to forty settlers before summer.", ar: "لم تعد القوافل تتوقف هنا.\nشيّد حصنًا قرب البئر القديمة وأوصل الماء إلى أربعين ساكنًا قبل الصيف." } },
  { id: "sample-2", speaker: "scorpion", requires: ["sample-1"], title: { en: "Sample: Night raiders", ar: "مثال: غزاة الليل" }, briefing: { en: "Hold the north gate until dawn.", ar: "احمِ البوابة الشمالية حتى الفجر." } },
];

interface Workbench { assault?: Assault; match?: FixtureMatch; stage?: Stage; hud?: HudHandle; online: FixtureOnline; services: typeof services; saves: SaveStore }
const online = new FixtureOnline(() => new FixtureMatch(0, query.has("reckoning")));
const workbench: Workbench = { online, services, saves };
Object.assign(window, { workbench });

let leave = (): void => undefined;
function menu(first?: Parameters<typeof createMenu>[2]): void {
  leave();
  leave = createMenu(root, { ...services, saves, version: "0.1.0", missions, online, onStart: (_, tutorial) => play(tutorial), onMission: () => play(false), onLoad: () => play(false),
    siege: { shelf, first: undefined, onBuild: () => play(false), onFight: (assault) => { workbench.assault = assault; play(false); }, onReplay: () => play(false), onTrial: () => play(false), onLeaveLink: () => undefined } }, first);
}
function play(tutorial: boolean, match = new FixtureMatch(state === "watch" ? SPECTATOR : 0, query.has("reckoning")), remote = false, castle?: SharedCastle): void {
  leave();
  const stage = new Stage(document.body);
  const stop = match.onView((view) => stage.update(view));
  const objectives = signal<readonly Objective[]>([
    { id: "a", text: services.settings.value.language === "ar" ? "اصمد حتى اليوم العشرين" : "Hold out until day 20", done: false },
    { id: "b", text: services.settings.value.language === "ar" ? "ابنِ برجًا عظيمًا" : "Build a great tower", done: false, optional: true },
  ]);
  const hud = createHud(root, {
    ...services, link: match, renderer: stage, tutorial, siege: query.has("siege") ? "Gate of Winds" : undefined, ...(!query.has("skirmish") && { objectives }), onQuit: () => menu(), ...(remote ? { onAgain: () => { menu("online"); void online.findMatch("ffa", true); } } : { onRestart: () => play(tutorial) }),
    ...(remote ? { online, castle, humans: (player: number) => (player === 0 ? { name: castle ? services.localization.t("office.pair", { name: "Amira", other: castle.partner.name }) : "Amira", look: { banner: 4, title: "well_digger" } } : undefined) } : { clock: match, saves: { store: saves, capture: async () => new Uint8Array(4096).fill(7), load: () => play(false), details: { map: 1, seed: "481516", gameVersion: "0.1.0" } } }),
  });
  Object.assign(workbench, { match, stage, hud });
  leave = () => { stop(); hud.dispose(); stage.dispose(); match.close(); };
  if (state === "won" || state === "lost") setTimeout(() => match.finish(state === "won" ? 0 : 1), 300);
  if (state !== "quiet") setTimeout(() => { match.raise(EventKind.underAttack, 57, 46); }, 400);
}
online.onMatch((link, { players: [castle] }) => play(false, link as FixtureMatch, true, castle && sharedBy(castle, "me")));

const screen = query.get("screen") ?? "main";
if (screen === "hud") play(query.has("tutorial"));
else {
  if (query.has("signedin")) void online.signIn("Amira", "correct horse");
  menu(screen as Parameters<typeof createMenu>[2]);
}
