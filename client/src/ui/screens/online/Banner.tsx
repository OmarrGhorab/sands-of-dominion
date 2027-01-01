import type { JSX } from "preact";
import type { OnlineApi } from "../../../network/contract";
import { Button, Icon } from "../../components";
import { useText } from "../../context";
import { useAttempt } from "./errors";

/** Shown over a match or the menu while the connection is down. */
export function OnlineBanner({ online }: { online: OnlineApi }): JSX.Element | null {
  const text = useText();
  const { busy, attempt } = useAttempt();
  const state = online.connection.value;
  const seconds = online.reconnectSeconds.value;
  if (state !== "reconnecting" && state !== "lost" && seconds === undefined) return null;
  return (
    <div class="sod-reconnect" role="alert">
      <Icon name="link" />
      <span><strong>{text.t(state === "lost" ? "online.lost" : state === "reconnecting" ? "online.reconnecting" : "online.waiting")}</strong>{seconds !== undefined && <small>{text.t("online.slotHeld", { time: text.duration(seconds) })}</small>}</span>
      {state !== "reconnecting" && <Button size="small" variant="primary" disabled={busy} onClick={() => void attempt(() => online.reconnect())}>{text.t("online.return")}</Button>}
    </div>
  );
}
