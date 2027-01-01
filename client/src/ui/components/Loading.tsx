import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { WorldRenderer } from "../../game/contract";
import { useText } from "../context";
import { Icon } from "./Icon";

const LOOK_MS = 100;

/** Covers the world until its models have arrived. Models that come later, with new buildings, no longer bring it back. */
export function Loading({ renderer }: { renderer: WorldRenderer }): JSX.Element | null {
  const text = useText();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done) return undefined;
    const timer = setInterval(() => { if (!renderer.loading) setDone(true); }, LOOK_MS);
    return () => clearInterval(timer);
  }, [done, renderer]);
  return done ? null : <div class="sod-loading"><Icon name="hourglass" /><p role="status">{text.t("loading")}</p></div>;
}
