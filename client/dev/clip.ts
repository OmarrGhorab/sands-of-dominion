import { signal } from "@preact/signals";
import { TICKS_PER_SECOND } from "../src/generated/interface";
import { film } from "../src/highlights/film";
import { Picture } from "../src/highlights/picture";
import { cuts, spanOf } from "../src/highlights/plan";
import { scoreFor } from "../src/highlights/score";
import { Search } from "../src/highlights/search";
import { listen } from "../src/highlights/sounds";
import { Titles } from "../src/highlights/titles";
import { lineFor, wordsFor } from "../src/highlights/words";
import { Localization, type Language } from "../src/localization";
import "../src/ui/styles/fonts.css";

/**
 * A highlight clip without playing for it: computer lords have a match among themselves. The query says which (`seed`, `size`,
 * `players`, `map`, `mode`, `ticks`), for whom (`me`), which of the best moments (`best`), `lang`, and then either the seconds of the clip
 * to draw as stills (`at`), or `film` with the pictures a second of a whole clip, which is left in `window.clip`.
 */
const query = new URLSearchParams(location.search);
const number = (name: string, otherwise: number): number => Number(query.get(name) ?? otherwise);
const log = document.querySelector("#log")!;
const say = (text: string): void => { log.textContent += `${text}\n`; console.log(text); };
document.body.dataset["ready"] = "no";

const [size, players, seed, me] = [number("size", 128), number("players", 2), number("seed", 1), number("me", 0)];
const seats = Array.from({ length: players }, (_, i) => [2, i, (i + seed) % 6, i === me ? 3 : 1]).flat();
const config = [size, seed, 0, number("map", 1), players, 200, 0, number("mode", 0), ...seats];
const search = new Search();
const started = performance.now();
const moments = await search.moments({ start: { config }, commands: [], ticks: number("ticks", 20000) }, me);
const moment = moments[number("best", 0)]!;
say(`${((performance.now() - started) / 1000).toFixed(1)} s to find ${moments.map(({ kind, tick, score }) => `${kind}@${tick} (${score.toFixed(0)})`).join(", ")}`);
say(JSON.stringify(moment));

const text = new Localization(signal<Language>(query.get("lang") === "ar" ? "ar" : "en"));
const score = scoreFor(moment.kind, number("turn", 0));
const plan = cuts(moment.kind, score.pulse, moment.before / TICKS_PER_SECOND);
const [from, to] = spanOf(plan);
const views = await search.reel(moment.tick + Math.floor(from * TICKS_PER_SECOND), moment.tick + Math.ceil(to * TICKS_PER_SECOND));
say(`${views.length} views, ${(views.reduce((sum, { words }) => sum + words.byteLength, 0) / 1e6).toFixed(1)} MB`);
const width = number("width", 270);
const words = wordsFor(moment, moment.foe === undefined ? undefined : text.lord((moment.foe + seed) % 6), text);
const canvas = document.createElement("canvas");

if (query.has("film")) {
  document.querySelector("#stills")!.append(canvas);
  const line = lineFor(moment, true, text);
  const before = performance.now();
  let told = 0;
  const clip = await film({ views, moment, player: me, cuts: plan, score, words, ...(line ? { line } : {}) }, { width, rate: number("film", 30), quality: "high", backend: "webgl2" }, canvas, (share) => {
    if (share - told > 0.1) { told = share; say(`${(share * 100).toFixed(0)} % after ${((performance.now() - before) / 1000).toFixed(0)} s`); }
  }, new AbortController().signal);
  say(`${clip.type}, ${(clip.size / 1e6).toFixed(1)} MB in ${((performance.now() - before) / 1000).toFixed(0)} s`);
  Object.assign(window, { clip });
} else {
  const picture = await Picture.open(views, moment, me, plan, { width, height: Math.round((width * 16) / 9), quality: "high", backend: "webgl2" });
  for (const { role, from: a, to: b, clock, pose } of picture.shots) {
    const { eye, look, fov } = pose(0);
    say(`${role} ${a.toFixed(1)}-${b.toFixed(1)} world ${clock[0]![1].toFixed(1)}..${clock.at(-1)![1].toFixed(1)} eye ${eye.map((v) => v.toFixed(0)).join(",")} look ${look.map((v) => v.toFixed(0)).join(",")} fov ${fov}`);
  }
  const { noises } = listen(views, moment.tick, picture.shots);
  say(`${noises.length} sounds: ${[...Map.groupBy(noises, ({ name }) => name)].map(([name, all]) => `${name} ${all.length}`).join(", ")}`);
  for (const second of (query.get("at") ?? "1,5.5,9,12,15,16,18,22,24.5,28").split(",").map(Number)) {
    const before = performance.now();
    do { picture.show(second); await new Promise((resolve) => setTimeout(resolve, 20)); } while (picture.loading);
    picture.show(second);
    const still = document.createElement("canvas");
    [still.width, still.height] = [picture.canvas.width, picture.canvas.height];
    const onto = still.getContext("2d")!;
    onto.drawImage(picture.canvas, 0, 0);
    const at = (role: string): number => plan.find((cut) => cut.role === role)!.from;
    (await Titles.open(onto, words, { opening: plan[0]!.to, drop: 16, after: at("after"), end: at("end"), length: 30 })).draw(second);
    document.querySelector("#stills")!.append(still);
    say(`${second}: ${(performance.now() - before).toFixed(0)} ms`);
  }
}
search.close();
document.body.dataset["ready"] = "yes";
