import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { OnlineApi, SharedMapRow } from "../../network/contract";
import { SaveError } from "../../saves/envelope";
import type { SaveEntry, SaveStore } from "../../saves/store";
import { Button, Dialog, Icon, IconButton, Tabs, TextField } from "../components";
import { useText } from "../context";
import { MAP_KEYS, SIZE_KEYS } from "./names";
import { useAttempt } from "./online/errors";
import { download } from "./Saves";

interface MapsProps { store: SaveStore; online?: OnlineApi | undefined; onNew: () => void; onPlay: (id: string) => void; onEdit: (id: string) => void; onBack: () => void }

function OwnMaps({ store, online, onPlay, onEdit }: MapsProps): JSX.Element {
  const text = useText();
  const [maps, setMaps] = useState<readonly SaveEntry[]>();
  const [problem, setProblem] = useState<string>();
  const [deleting, setDeleting] = useState<string>();
  const [shared, setShared] = useState<ReadonlySet<string>>(new Set());
  const { busy, problem: shareProblem, attempt: ask } = useAttempt();
  const picker = useRef<HTMLInputElement>(null);
  const refresh = (): Promise<void> => store.maps().then(setMaps, () => { setMaps([]); setProblem(text.t("saves.unavailable")); });
  useEffect(() => { void refresh(); }, [store]);
  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    setProblem(undefined);
    try { await work(); } catch (error) { setProblem(text.t(error instanceof SaveError ? `saves.error.${error.reason}` : "saves.failed.info")); }
    await refresh();
  };
  const share = (map: SaveEntry): void => void ask(async () => { await online!.shareMap(await store.export(map.id), map); setShared(new Set([...shared, map.id])); });
  const warning = problem ?? (shareProblem && text.t(shareProblem));
  return (
    <div class="sod-saves">
      {warning && <p class="sod-alert" role="alert"><Icon name="warning" />{warning}</p>}
      {maps?.length === 0 && <p class="sod-empty">{text.t("maps.none")}</p>}
      <ul class="sod-save-list">
        {maps?.map((map) => (
          <li key={map.id}>
            <img src={map.preview} alt="" width="72" height="72" />
            <div class="sod-save-text"><strong><bdi>{map.name}</bdi></strong><small>{text.t(MAP_KEYS[map.map] ?? "map.oasis")} · {text.t(SIZE_KEYS[map.size] ?? "size.medium")}</small><small><bdi>{map.rules?.description}</bdi></small></div>
            <div class="sod-save-actions">
              {deleting === map.id ? <><Button size="small" variant="danger" onClick={() => void attempt(async () => { await store.remove(map.id); setDeleting(undefined); })}>{text.t("saves.delete")}</Button><Button size="small" onClick={() => setDeleting(undefined)}>{text.t("cancel")}</Button></> : <>
                <Button size="small" variant="primary" onClick={() => onPlay(map.id)}>{text.t("maps.play")}</Button>
                <Button size="small" onClick={() => onEdit(map.id)}>{text.t("maps.edit")}</Button>
                {online?.account.value && !online.account.value.guest && <IconButton size="small" icon={shared.has(map.id) ? "check" : "online"} disabled={busy || shared.has(map.id)} label={text.t(shared.has(map.id) ? "maps.isShared" : "maps.share")} onClick={() => share(map)} />}
                <IconButton size="small" icon="saveFile" label={text.t("saves.export")} onClick={() => void attempt(async () => download(map.name, "sodmap", await store.export(map.id)))} />
                <IconButton size="small" icon="demolish" danger label={text.t("saves.delete")} onClick={() => setDeleting(map.id)} />
              </>}
            </div>
          </li>
        ))}
      </ul>
      {/* The browser's file chooser can only be opened by a file input. It stays hidden and the button drives it. */}
      <input ref={picker} type="file" accept=".sodmap" hidden onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void attempt(async () => store.import(new Uint8Array(await file.arrayBuffer()))); }} />
      <Button icon="openFile" onClick={() => picker.current?.click()}>{text.t("maps.import")}</Button>
    </div>
  );
}

function SharedMaps({ store, online, onPlay }: MapsProps & { online: OnlineApi }): JSX.Element {
  const text = useText();
  const [search, setSearch] = useState("");
  const [maps, setMaps] = useState<readonly SharedMapRow[]>();
  const { busy, problem, attempt } = useAttempt();
  const find = (): void => void attempt(async () => setMaps(await online.maps(search.trim())));
  useEffect(find, [online.account.value?.id]);
  if (!online.account.value) return <p class="sod-empty">{text.t("maps.signIn")}</p>;
  const play = (map: SharedMapRow): void => void attempt(async () => onPlay((await store.import(await online.downloadMap(map.id))).id));
  return (
    <div class="sod-saves">
      <div class="sod-save-new"><TextField label={text.t("maps.search")} value={search} maxLength={40} onInput={setSearch} onSubmit={find} /><Button disabled={busy} onClick={find}>{text.t("maps.find")}</Button></div>
      {problem && <p class="sod-alert" role="alert"><Icon name="warning" />{text.t(problem)}</p>}
      {maps?.length === 0 && <p class="sod-empty">{text.t("maps.noneShared")}</p>}
      <ul class="sod-rooms">
        {maps?.map((map) => (
          <li key={map.id}>
            <div><strong><bdi>{map.name}</bdi></strong><small><bdi>{map.description}</bdi></small></div>
            <span>{text.t("maps.by", { name: map.author })}</span><span>{text.t(SIZE_KEYS[map.size] ?? "size.medium")}</span><span>{text.t("maps.downloads", { count: map.downloads })}</span>
            {map.author === online.account.value?.name && <Button size="small" disabled={busy} onClick={() => void attempt(() => online.withdrawMap(map.id)).then(find)}>{text.t("maps.withdraw")}</Button>}
            <Button size="small" variant="primary" disabled={busy} onClick={() => play(map)}>{text.t("maps.play")}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Maps made in the editor, here and by others. */
export function MapsScreen(props: MapsProps): JSX.Element {
  const text = useText();
  const [page, setPage] = useState<"own" | "shared">("own");
  const { online, onNew, onBack } = props;
  return (
    <Dialog size="large" icon="maps" title={text.t("main.maps")} onClose={onBack} footer={<><Button onClick={onBack}>{text.t("back")}</Button><Button variant="primary" size="large" icon="plus" onClick={onNew}>{text.t("maps.new")}</Button></>}>
      {online ? <Tabs label={text.t("main.maps")} tabs={[{ id: "own", label: text.t("maps.own") }, { id: "shared", label: text.t("maps.shared") }]} value={page} onChange={setPage}>{page === "own" ? <OwnMaps {...props} /> : <SharedMaps {...props} online={online} />}</Tabs> : <OwnMaps {...props} />}
    </Dialog>
  );
}
