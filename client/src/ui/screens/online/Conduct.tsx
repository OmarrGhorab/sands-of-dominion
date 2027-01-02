import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Account, OnlineApi, Someone } from "../../../network/contract";
import type { ReportReason, SanctionKind } from "../../../network/online/messages";
import { Button, Dialog, Segmented, Select, TextField } from "../../components";
import { useText } from "../../context";
import { useAttempt } from "./errors";
import { Problem, useLoaded } from "./shared";

const REASONS: readonly ReportReason[] = ["abuse", "cheating", "name", "spam", "other"];
const KINDS: readonly SanctionKind[] = ["mute", "ban", "pardon"];
const DAYS = [1, 7, 30, 365];

function ReportDialog({ online, person, onClose }: { online: OnlineApi; person: Someone; onClose: (sent: boolean) => void }): JSX.Element {
  const text = useText();
  const [reason, setReason] = useState<ReportReason>("abuse");
  const [details, setDetails] = useState("");
  const { busy, problem, attempt } = useAttempt();
  const send = (): void => void attempt(() => online.report(person.id, reason, details.trim())).then((sent) => { if (sent) onClose(true); });
  return (
    <Dialog size="small" icon="warning" title={text.t("report.title", { name: person.name })} onClose={() => onClose(false)} footer={<><Button onClick={() => onClose(false)}>{text.t("cancel")}</Button><Button variant="primary" disabled={busy} onClick={send}>{text.t("report.send")}</Button></>}>
      <div class="sod-sign-in">
        <Select label={text.t("report.reason")} value={reason} options={REASONS.map((value) => ({ value, label: text.t(`report.${value}`) }))} onChange={setReason} />
        <TextField label={text.t("report.details")} value={details} maxLength={500} autoFocus onInput={setDetails} onSubmit={send} />
        <p class="sod-second">{text.t("report.info")}</p>
        <Problem problem={problem} />
      </div>
    </Dialog>
  );
}

export function SanctionDialog({ online, person, report, onClose }: { online: OnlineApi; person: Someone; report?: string; onClose: (done: boolean) => void }): JSX.Element {
  const text = useText();
  const [kind, setKind] = useState<SanctionKind>("mute");
  const [days, setDays] = useState(DAYS[0]!);
  const [reason, setReason] = useState("");
  const { busy, problem, attempt } = useAttempt();
  const apply = (): void => {
    if (reason.trim()) void attempt(() => online.sanction({ user: person.id, kind, hours: kind === "pardon" ? 0 : days * 24, reason: reason.trim(), report: report ?? null })).then((done) => { if (done) onClose(true); });
  };
  return (
    <Dialog size="small" icon="guard" title={text.t("sanction.title", { name: person.name })} onClose={() => onClose(false)} footer={<><Button onClick={() => onClose(false)}>{text.t("cancel")}</Button><Button variant="danger" disabled={busy || !reason.trim()} onClick={apply}>{text.t("sanction.apply")}</Button></>}>
      <div class="sod-sign-in">
        <Segmented label={text.t("sanction.kind")} hideLabel value={kind} options={KINDS.map((value) => ({ value, label: text.t(`sanction.${value}`) }))} onChange={setKind} />
        {kind !== "pardon" && <Segmented label={text.t("sanction.length")} value={days} options={DAYS.map((value) => ({ value, label: text.t("days", { count: value }) }))} onChange={setDays} />}
        <TextField label={text.t("sanction.reason")} value={reason} maxLength={500} autoFocus onInput={setReason} onSubmit={apply} />
        <Problem problem={problem} />
      </div>
    </Dialog>
  );
}

/** What can be done about another player, under their page. */
export function Conduct({ online, account, person }: { online: OnlineApi; account: Account; person: Someone }): JSX.Element {
  const text = useText();
  const { value: friends, reload } = useLoaded(() => online.friends(), person.id);
  const { busy, problem, attempt } = useAttempt();
  const [open, setOpen] = useState<"report" | "sanction">();
  const [reported, setReported] = useState(false);
  const known = friends?.find(({ id }) => id === person.id);
  const act = (work: () => Promise<void>): void => void attempt(work).then(reload);
  return (
    <>
      <Problem problem={problem} />
      {friends && !known && <Button icon="plus" disabled={busy} onClick={() => act(() => online.addFriend(person.name))}>{text.t("friends.add")}</Button>}
      {friends && <Button disabled={busy} onClick={() => act(() => online.block(person.id, !known?.blocked))}>{text.t(known?.blocked ? "friends.unblock" : "friends.block")}</Button>}
      <Button icon={reported ? "check" : "warning"} disabled={reported} onClick={() => setOpen("report")}>{text.t(reported ? "report.sent" : "report.open")}</Button>
      {account.moderator && <Button icon="guard" onClick={() => setOpen("sanction")}>{text.t("sanction.open")}</Button>}
      {open === "report" && <ReportDialog online={online} person={person} onClose={(sent) => { setOpen(undefined); if (sent) setReported(true); }} />}
      {open === "sanction" && <SanctionDialog online={online} person={person} onClose={() => setOpen(undefined)} />}
    </>
  );
}
