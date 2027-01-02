import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Account, MatchRow, OnlineApi } from "../../../network/contract";
import { rankOf } from "../../../network/progress";
import { IconButton, Medal, Segmented } from "../../components";
import { useText } from "../../context";
import { MAP_KEYS } from "../names";
import { useAttempt } from "./errors";
import { LADDER_NAMES, LADDERS, rankName, titleName, type Ladder } from "./Honours";
import { PersonButton } from "./Profile";
import { Pending, Problem, Table, useLoaded, type ShowReplay } from "./shared";
import { nameOfCastle } from "../siege/target";

export function Leaderboard({ online, account }: { online: OnlineApi; account: Account }): JSX.Element {
  const text = useText();
  const [mode, setMode] = useState<Ladder>("1v1");
  const { value: board, problem } = useLoaded(() => online.leaderboard(mode), mode);
  return (
    <>
      <div class="sod-board-head"><Segmented label={text.t("room.mode")} hideLabel value={mode} options={LADDERS.map((value) => ({ value, label: text.t(LADDER_NAMES[value]) }))} onChange={setMode} />{board && <span class="sod-second">{text.t("board.season", { season: board.season, date: text.day(board.ends) })}</span>}</div>
      {!board ? <Pending problem={problem} /> : !board.entries.length ? <p class="sod-empty">{text.t("board.empty")}</p> : (
        <Table label={text.t("board.title")} head={["board.rank", "results.player", "board.rating", "board.games", "board.wins"]} name="results.player">
          {board.entries.map((row) => {
            const rank = rankOf(row.rating);
            return (
              <tr key={row.id} class={row.id === account.id ? "is-me" : ""}>
                <td>{text.number(row.rank)}</td>
                <th scope="row"><PersonButton online={online} person={row}><small>{titleName(text, row.look.title)}</small></PersonButton></th>
                <td><span class="sod-board-rank"><small>{rankName(text, rank)}</small><Medal rank={rank} />{text.number(row.rating)}</span></td><td>{text.number(row.games)}</td><td>{text.number(row.victories)}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}

export function History({ online, onReplay }: { online: OnlineApi; onReplay: ShowReplay | undefined }): JSX.Element {
  const text = useText();
  const { busy, problem: replayProblem, attempt } = useAttempt();
  const { value: rows, problem } = useLoaded<readonly MatchRow[]>(() => online.history());
  if (!rows) return <Pending problem={problem} />;
  if (!rows.length) return <p class="sod-empty">{text.t("history.empty")}</p>;
  const watch = ({ id, castle }: MatchRow): void => void attempt(async () => onReplay!(await online.replay(id), castle === undefined ? undefined : nameOfCastle(text, castle)));
  return (
    <>
      <Problem problem={replayProblem} />
      <Table label={text.t("history.title")} head={["history.when", "history.result", "skirmish.map", "history.against", "history.length", "board.rating", "experience", "replay.title"]} name="history.against">
        {rows.map((row) => (
          <tr key={row.id}>
            <td>{text.date(row.playedAt)}</td><td class={row.won ? "is-good" : "is-bad"}>{row.place && row.sides > 2 ? text.t("history.place", { place: row.place, count: row.sides }) : text.t(row.won ? "history.won" : "history.lost")}</td>
            <td>{text.t(MAP_KEYS[row.map] ?? "map.oasis")}</td><th scope="row"><span class="sod-people">{row.opponents.map(({ id, name }, i) => (id ? <PersonButton key={i} online={online} person={{ id, name }} /> : <bdi key={i}>{row.castle === undefined ? name : text.t("siege.row", { name: nameOfCastle(text, row.castle) })}</bdi>))}</span></th><td>{text.duration(row.seconds)}</td><td>{row.ratingChange === undefined ? "–" : text.signed(row.ratingChange)}</td><td>{text.number(row.experience)}</td>
            <td>{row.hasReplay && onReplay && <IconButton size="small" icon="command.play" disabled={busy} label={text.t("replay.watch")} onClick={() => watch(row)} />}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
