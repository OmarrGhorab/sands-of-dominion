import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { OnlineApi } from "../../network/contract";
import type { SaveStore } from "../../saves/store";
import { Button, IconButton } from "../components";
import { useText } from "../context";
import { MAP_KEYS } from "./names";
import { useAttempt } from "./online/errors";
import { Pending, Problem, useLoaded } from "./online/shared";

/** Saves that stay with the account, for the next device. `changes` counts up when one was added. */
export function CloudSaves({ online, store, changes, onFetched }: { online: OnlineApi; store: SaveStore; changes: number; onFetched: () => Promise<void> }): JSX.Element {
  const text = useText();
  const account = online.account.value?.id;
  const { value: saves, problem, reload } = useLoaded(async () => (account ? online.cloudSaves() : []), `${account} ${changes}`);
  const { busy, problem: actProblem, attempt } = useAttempt();
  const [deleting, setDeleting] = useState<string>();
  if (!account) return <section><h3>{text.t("cloud.title")}</h3><p class="sod-second">{text.t("cloud.signIn")}</p></section>;
  const fetchSave = (slot: string): void => void attempt(async () => { await store.import(await online.fetchSave(slot)); await onFetched(); });
  const remove = (slot: string): void => void attempt(() => online.removeCloudSave(slot)).then(() => { setDeleting(undefined); reload(); });
  return (
    <section>
      <h3>{text.t("cloud.title")}</h3>
      <Problem problem={actProblem} />
      {!saves ? <Pending problem={problem} /> : !saves.length ? <p class="sod-second">{text.t("cloud.none")}</p> : (
        <ul class="sod-save-list">
          {saves.map(({ slot, details }) => (
            <li key={slot}>
              <img src={details.preview} alt="" width="72" height="72" />
              <div class="sod-save-text"><strong><bdi>{details.name}</bdi></strong><small>{text.t("cloud.day", { day: details.day })} · {text.t(MAP_KEYS[details.map] ?? "map.oasis")}</small><small>{text.date(details.savedAt)}</small></div>
              <div class="sod-save-actions">
                {deleting === slot
                  ? <><Button size="small" variant="danger" disabled={busy} onClick={() => remove(slot)}>{text.t("saves.delete")}</Button><Button size="small" onClick={() => setDeleting(undefined)}>{text.t("cancel")}</Button></>
                  : <><Button size="small" disabled={busy} onClick={() => fetchSave(slot)}>{text.t("cloud.fetch")}</Button><IconButton size="small" icon="demolish" danger label={text.t("saves.delete")} onClick={() => setDeleting(slot)} /></>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
