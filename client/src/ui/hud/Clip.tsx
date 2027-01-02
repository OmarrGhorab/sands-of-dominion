import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Clip, Studio } from "../../highlights/studio";
import { Button, IconButton, Panel, ProgressBar } from "../components";
import { useText } from "../context";
import { download } from "../screens/Saves";
import { useHud } from "./context";

/** The video of the player's best moment: offers it, shows how it is made, plays it, and hands it over. */
export function ClipCard({ studio, won }: { studio: Studio; won: boolean }): JSX.Element {
  const { model, nameOf } = useHud();
  const text = useText();
  useEffect(() => {
    studio.shown = true;
    void studio.open(model.viewer, won, (id) => { const foe = model.players().find((player) => player.id === id); return foe && nameOf(foe); });
    return () => { studio.shown = false; };
  }, [studio]);
  const stage = studio.stage.value;
  const { at } = stage;
  const moment = at === "filming" ? stage.moment : at === "ready" ? stage.clip.moment : undefined;
  const make = (): void => void studio.make();
  return (
    <Panel class="sod-clip" label={text.t("clip.title")}>
      <div class="sod-clip-picture">{at === "filming" ? <Preview studio={studio} /> : at === "ready" ? <Player key={stage.clip.url} clip={stage.clip} /> : null}</div>
      <div class="sod-clip-words">
        <h3>{text.t("clip.title")}</h3>
        {moment && <p><strong>{text.t(`clip.${moment.kind}`)}</strong> <span class="sod-second">{text.t("clip.over", { day: moment.day })}</span></p>}
        {at === "offered" && <p>{text.t("clip.offer")}</p>}
        {(at === "failed" || at === "unable") && <p role="status">{text.t(`clip.${at}`)}</p>}
        {(at === "searching" || at === "filming") && <>
          <p role="status">{text.t(`clip.${at}`)}{at === "filming" && stage.left !== undefined && <> <span class="sod-second sod-number">{text.t("clip.left", { time: text.duration(stage.left) })}</span></>}</p>
          <ProgressBar label={text.t(`clip.${at}`)} tone="action" value={stage.share * 100} max={100} text={text.percent(Math.round(stage.share * 100))} />
        </>}
        {at === "ready" && <p class="sod-second sod-number">{text.t("clip.facts", { width: String(stage.clip.width), height: String((stage.clip.width * 16) / 9), size: Math.max(0.1, stage.clip.file.size / 1e6) })}</p>}
        <p class="sod-clip-actions">
          {at === "offered" && <Button icon="command.play" onClick={make}>{text.t("clip.make")}</Button>}
          {at === "failed" && <Button icon="restart" onClick={make}>{text.t("clip.retry")}</Button>}
          {(at === "searching" || at === "filming") && <Button size="small" variant="quiet" onClick={() => studio.stop()}>{text.t("clip.stop")}</Button>}
          {at === "ready" && <>
            <Button variant="primary" icon="saveFile" onClick={() => download(stage.clip.file.name.replace(/\.mp4$/, ""), "mp4", stage.clip.file, stage.clip.file.type)}>{text.t("clip.save")}</Button>
            {canShare(stage.clip.file) && <Button icon="send" onClick={() => share(stage.clip.file)}>{text.t("clip.share")}</Button>}
            {stage.more && <Button icon="next" onClick={make}>{text.t("clip.more")}</Button>}
          </>}
        </p>
      </div>
    </Panel>
  );
}

const canShare = (file: File): boolean => typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
/** Closing the sheet of the system without choosing anything counts as an error there, and is none. */
const share = (file: File): void => void navigator.share({ files: [file] }).catch(() => undefined);

/** The film as it grows. */
function Preview({ studio }: { studio: Studio }): JSX.Element {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => { place.current!.append(studio.canvas); return () => studio.canvas.remove(); }, [studio]);
  return <div ref={place} aria-hidden="true" />;
}

function Player({ clip }: { clip: Clip }): JSX.Element {
  const { audio, settings } = useHud();
  const text = useText();
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [second, setSecond] = useState(0);
  const { muted, volumes } = settings.signal.value;
  useEffect(() => { video.current!.volume = muted ? 0 : volumes.master; }, [muted, volumes.master]);
  const toggle = (): void => {
    const { current } = video;
    if (!current) return;
    if (!current.paused) { current.pause(); return; }
    // The clip brings its own music.
    audio.setMood("silence");
    audio.speaker.silence();
    void current.play().catch(() => undefined);
  };
  return (
    <>
      <video ref={video} class={playing ? "is-playing" : ""} src={clip.url} playsInline preload="auto" aria-label={text.t(`clip.${clip.moment.kind}`)} onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(event) => setSecond(event.currentTarget.currentTime)} />
      <IconButton icon={playing ? "command.pause" : "command.play"} label={text.t(playing ? "clip.pause" : "clip.play")} onClick={toggle} />
      <ProgressBar thin tone="action" label={text.t("clip.position")} value={second} max={video.current?.duration || 30} text={text.duration(second)} />
    </>
  );
}
