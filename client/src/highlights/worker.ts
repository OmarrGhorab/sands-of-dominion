import { View } from "../game/view";
import { loadEngine } from "../simulation/load";
import { Playback } from "../simulation/playback";
import type { Recording } from "../simulation/protocol";
import { Scout } from "./moments";
import type { Reply, Request } from "./protocol";

/** The viewer who sees everything and rules nobody. */
const OBSERVER = 255;
const MOMENTS = 3;
/** Ticks between two views: enough to know who was where, and as many as a match shows a second. */
const GLANCE = 10;
const FRAME = 2;

const post = (reply: Reply, transfer: Transferable[] = []): void => postMessage(reply, { transfer });

let playback: Playback;
/** World ticks before the recording began, which is not the beginning of a match that goes on from a save. */
let earlier = 0;

async function scan(recording: Recording, player: number): Promise<void> {
  playback = await Playback.open(await WebAssembly.compile(await loadEngine()), recording);
  const scout = new Scout(player);
  const first = new View(playback.sim.view(OBSERVER, true));
  earlier = first.tick;
  scout.watch(first);
  const beat = Math.max(GLANCE, Math.floor(recording.ticks / 100));
  let told = 0;
  while (playback.tick < recording.ticks) {
    playback.step();
    if (playback.tick % GLANCE === 0 || playback.tick === recording.ticks) scout.watch(new View(playback.sim.view(OBSERVER, false)));
    if (playback.tick - told >= beat) { told = playback.tick; post({ kind: "watched", share: told / recording.ticks }); }
  }
  post({ kind: "moments", moments: scout.moments(MOMENTS) });
}

async function reel(from: number, to: number): Promise<void> {
  await playback.seek(Math.max(0, from - earlier));
  const views = [playback.sim.view(OBSERVER, true)];
  while (playback.tick < to - earlier) {
    for (let i = 0; i < FRAME; i++) playback.step();
    views.push(playback.sim.view(OBSERVER, false));
  }
  post({ kind: "reel", views }, views.map(({ buffer }) => buffer));
}

onmessage = ({ data }: MessageEvent<Request>): void => {
  (data.kind === "scan" ? scan(data.recording, data.player) : reel(data.from, data.to)).catch((error: unknown) => post({ kind: "failed", message: error instanceof Error ? error.message : String(error) }));
};
