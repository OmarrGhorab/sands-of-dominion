import type { JSX } from "preact";
import type { OnlineApi } from "../../../network/contract";
import { Button, Dialog, Icon } from "../../components";
import { useText } from "../../context";
import { useAttempt } from "./errors";

/** Asks about the oldest open invitation, wherever in the menu the player is. */
export function Invitations({ online, onAccepted }: { online: OnlineApi; onAccepted: () => void }): JSX.Element | null {
  const text = useText();
  const { busy, problem, attempt } = useAttempt();
  const invitation = online.invitations.value[0];
  if (!invitation) return problem ? <div class="sod-status" role="alert"><Icon name="warning" />{text.t(problem)}</div> : null;
  const answer = (accept: boolean): void => void attempt(() => online.answerInvitation(invitation, accept)).then((ok) => { if (ok && accept) onAccepted(); });
  return (
    <Dialog size="small" icon="friends" title={text.t("invite.title")} onClose={() => answer(false)} footer={<><Button disabled={busy} onClick={() => answer(false)}>{text.t("invite.decline")}</Button><Button variant="primary" autoFocus disabled={busy} onClick={() => answer(true)}>{text.t("invite.accept")}</Button></>}>
      <p>{text.t("invite.text", { name: invitation.from, room: invitation.room })}</p>
    </Dialog>
  );
}
