import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { SaveError } from "../../saves/envelope";
import type { SaveEntry, SaveStore } from "../../saves/store";
import { Button, Icon, IconButton, TextField } from "../components";
import { useText } from "../context";
import type { OnlineApi } from "../../network/contract";
import { CloudSaves } from "./CloudSaves";
import { MAP_KEYS } from "./names";
import { useAttempt } from "./online/errors";

interface SavesViewProps {
  store: SaveStore;
  onLoad: (id: string) => void;
  /** Present when there is a match to save. */
  onSave?: (name: string, id?: string) => Promise<void>;
  /** Where the account keeps saves. Only the menu offers it. */
  online?: OnlineApi | undefined;
}

const SEASONS = ["season.spring", "season.summer", "season.autumn", "season.winter"] as const;

export function download(name: string, ending: string, file: Uint8Array<ArrayBuffer>): void {
  const url = URL.createObjectURL(new Blob([file], { type: "application/octet-stream" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "save"}.${ending}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SavesView({ store, onLoad, onSave, online }: SavesViewProps): JSX.Element {
  const text = useText();
  const [entries, setEntries] = useState<readonly SaveEntry[]>();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [deleting, setDeleting] = useState<string>();
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const { busy, problem: keepProblem, attempt: ask } = useAttempt();
  const picker = useRef<HTMLInputElement>(null);
  const refresh = (): Promise<void> => store.list().then(setEntries, () => { setEntries([]); setProblem(text.t("saves.unavailable")); });
  useEffect(() => { void refresh(); }, [store]);

  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(text.t(error instanceof SaveError ? `saves.error.${error.reason}` : "saves.failed.info"));
    }
    await refresh();
  };
  const save = (id?: string, as = name): void => void attempt(async () => { await onSave!(as.trim() || text.t("saves.defaultName"), id); setName(""); });
  const keep = (entry: SaveEntry): void => void ask(async () => { await online!.keepSave(await store.export(entry.id), entry); setKept(new Set([...kept, entry.id])); });
  const warning = problem ?? (keepProblem && text.t(keepProblem));
  return (
    <div class="sod-saves">
      {onSave && <div class="sod-save-new"><TextField label={text.t("saves.name")} value={name} placeholder={text.t("saves.defaultName")} maxLength={40} autoFocus onInput={setName} onSubmit={() => save()} /><Button variant="primary" icon="save" onClick={() => save()}>{text.t("saves.save")}</Button></div>}
      {warning && <p class="sod-alert" role="alert"><Icon name="warning" />{warning}</p>}
      {entries?.length === 0 && <p class="sod-empty">{text.t("saves.none")}</p>}
      <ul class="sod-save-list">
        {entries?.map((entry) => (
          <li key={entry.id}>
            <img src={entry.preview} alt="" width="72" height="72" />
            <div class="sod-save-text">
              {editing?.id === entry.id
                ? <div class="sod-save-rename"><TextField label={text.t("saves.name")} hideLabel value={editing.name} maxLength={40} onInput={(next) => setEditing({ id: entry.id, name: next })} onSubmit={() => void attempt(async () => { await store.rename(entry.id, editing.name.trim() || entry.name); setEditing(undefined); })} /><IconButton size="small" icon="check" label={text.t("saves.rename")} onClick={() => void attempt(async () => { await store.rename(entry.id, editing.name.trim() || entry.name); setEditing(undefined); })} /></div>
                : <strong><bdi>{entry.name}</bdi>{(entry.kind === "quick" || entry.kind === "auto") && <em>{text.t(`saves.kind.${entry.kind}`)}</em>}</strong>}
              <small>{text.t("time.day", { day: entry.day, season: text.t(SEASONS[entry.season & 3]!) })} · {text.t(MAP_KEYS[entry.map] ?? "map.oasis")}</small>
              <small>{text.date(entry.savedAt)}</small>
            </div>
            <div class="sod-save-actions">
              {deleting === entry.id
                ? <><Button size="small" variant="danger" onClick={() => void attempt(async () => { await store.remove(entry.id); setDeleting(undefined); })}>{text.t("saves.delete")}</Button><Button size="small" onClick={() => setDeleting(undefined)}>{text.t("cancel")}</Button></>
                : <>
                  {onSave ? entry.kind === "manual" && <Button size="small" onClick={() => save(entry.id, entry.name)}>{text.t("saves.overwrite")}</Button> : <Button size="small" variant="primary" onClick={() => onLoad(entry.id)}>{text.t("saves.load")}</Button>}
                  {online?.account.value && <IconButton size="small" icon={kept.has(entry.id) ? "check" : "online"} disabled={busy || kept.has(entry.id)} label={text.t(kept.has(entry.id) ? "cloud.kept" : "cloud.keep")} onClick={() => keep(entry)} />}
                  <IconButton size="small" icon="credits" label={text.t("saves.rename")} onClick={() => setEditing({ id: entry.id, name: entry.name })} />
                  <IconButton size="small" icon="saveFile" label={text.t("saves.export")} onClick={() => void attempt(async () => download(entry.name, "sodsave", await store.export(entry.id)))} />
                  <IconButton size="small" icon="demolish" danger label={text.t("saves.delete")} onClick={() => setDeleting(entry.id)} />
                </>}
            </div>
          </li>
        ))}
      </ul>
      {!onSave && <>
        {/* The browser's file chooser can only be opened by a file input. It stays hidden and the button drives it. */}
        <input ref={picker} type="file" accept=".sodsave" hidden onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void attempt(async () => store.import(new Uint8Array(await file.arrayBuffer()))); }} />
        <Button icon="openFile" onClick={() => picker.current?.click()}>{text.t("saves.import")}</Button>
        {online && <CloudSaves online={online} store={store} changes={kept.size} onFetched={refresh} />}
      </>}
    </div>
  );
}
