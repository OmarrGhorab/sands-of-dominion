import type { WorldRenderer } from "../../game/contract";
import type { OfficeName, SharedCastle } from "../../game/offices";
import type { AudioEngine } from "../../audio/engine";
import type { Localization } from "../../localization";
import { OnlineError, type OnlineApi } from "../../network/contract";
import type { Call, Spot } from "../../network/online/messages";
import type { ToastTone } from "../components/Toast";
import type { IconName } from "../icons";
import type { Happenings } from "./happenings";
import type { Notices } from "./notices";

/** What two rulers of a castle tell each other with one click. The calls with a sign are about a place, and it stands there on the map. */
export const CALLS: Readonly<Record<Call, { icon: IconName; tone: ToastTone; sign?: IconName }>> = {
  look: { icon: "eye", tone: "warning", sign: "command.rally" },
  defend: { icon: "guard", tone: "danger", sign: "alarm" },
  attack: { icon: "skirmish", tone: "danger", sign: "command.attack" },
  soldiers: { icon: "army", tone: "warning" },
  gold: { icon: "good.gold", tone: "warning" },
  weapons: { icon: "good.bows", tone: "warning" },
  people: { icon: "population", tone: "warning" },
  yes: { icon: "check", tone: "good" },
  no: { icon: "cross", tone: "info" },
};
/** What only the other one can do. */
const ASKED: Readonly<Record<OfficeName, readonly Call[]>> = { vizier: ["defend", "attack", "soldiers"], general: ["gold", "weapons", "people"] };
/** What a ruler with this office has to say. */
export const callsOf = (office: OfficeName): readonly Call[] => ["look", ...ASKED[office], "yes", "no"];

const SENT_MS = 3500;

interface Around {
  castle: SharedCastle;
  online: OnlineApi;
  notices: Notices;
  happenings: Happenings;
  renderer: WorldRenderer;
  localization: Localization;
  audio: AudioEngine;
}

/** Carries the calls between this screen and the other ruler's. */
export function connectCalls({ castle: { partner: { name } }, online, notices, happenings, renderer, localization: text, audio }: Around): { send: (call: Call, spot?: Spot) => void; stop: () => void } {
  const show = (call: Call, spot: Spot | undefined, alarm: boolean): void => {
    const { sign, tone } = CALLS[call];
    if (!spot || !sign) return;
    happenings.point(spot, { icon: sign, tone, alarm, title: `call.${call}` });
    renderer.showOrder(spot.x, spot.y, tone === "danger" ? "attack" : "move");
  };
  const stop = online.onCall((call, spot) => {
    const { icon, tone } = CALLS[call];
    show(call, spot, true);
    notices.add({ group: `call:${call}`, tone, icon, place: spot, urgent: true, title: () => text.t("call.heard", { name, call: text.t(`call.${call}`) }), detail: spot && (() => text.t("event.jump")) });
    audio.play(tone === "danger" ? "horn" : "notify");
  });
  const send = (call: Call, spot?: Spot): void => {
    online.call(call, spot).then(
      () => {
        show(call, spot, false);
        notices.add({ group: `sent:${call}`, tone: "info", icon: CALLS[call].icon, title: () => text.t("call.sent", { name, call: text.t(`call.${call}`) }) }, SENT_MS);
      },
      (error: unknown) => notices.add({ group: "sent", tone: "warning", icon: "missing", title: () => text.t(`online.error.${error instanceof OnlineError ? error.code : "unknown"}`) }, SENT_MS),
    );
  };
  return { send, stop };
}
