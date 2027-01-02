import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { OnlineApi } from "../../../network/contract";
import type { Report } from "../../../network/online/messages";
import { Button } from "../../components";
import { useText } from "../../context";
import { SanctionDialog } from "./Conduct";
import { useAttempt } from "./errors";
import { PersonButton } from "./Profile";
import { Pending, Problem, useLoaded } from "./shared";

/** The open reports, oldest first. Only moderators get here, and the server checks that again. */
export function Moderation({ online }: { online: OnlineApi }): JSX.Element {
  const text = useText();
  const { value: reports, problem, reload } = useLoaded(() => online.reports());
  const { busy, problem: actProblem, attempt } = useAttempt();
  const [judged, setJudged] = useState<Report>();
  if (!reports) return <Pending problem={problem} />;
  return (
    <>
      <Problem problem={actProblem} />
      {!reports.length && <p class="sod-empty">{text.t("moderation.none")}</p>}
      <ul class="sod-rooms">
        {reports.map((report) => (
          <li key={report.id}>
            <div>
              <PersonButton online={online} person={{ id: report.user, name: report.name }} />
              <small>{text.t(`report.${report.reason}`)}, {text.date(report.at)}{report.by && <>, {text.t("moderation.by")} <bdi>{report.by}</bdi></>}</small>
              {report.details && <p><bdi>{report.details}</bdi></p>}
              {!!report.chat.length && <blockquote class="sod-heard">{report.chat.map((line, i) => <p key={i}><bdi>{line}</bdi></p>)}</blockquote>}
            </div>
            <Button size="small" disabled={busy} onClick={() => void attempt(() => online.dismissReport(report.id)).then(reload)}>{text.t("moderation.dismiss")}</Button>
            <Button size="small" icon="guard" onClick={() => setJudged(report)}>{text.t("sanction.open")}</Button>
          </li>
        ))}
      </ul>
      {judged && <SanctionDialog online={online} person={{ id: judged.user, name: judged.name }} report={judged.id} onClose={(done) => { setJudged(undefined); if (done) reload(); }} />}
    </>
  );
}
