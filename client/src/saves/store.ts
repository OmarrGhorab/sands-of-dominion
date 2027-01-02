import { pack, readDetails, unpack, type SaveDetails } from "./envelope";

export type SaveKind = "manual" | "quick" | "auto" | "map";
export interface SaveEntry extends SaveDetails { id: string; kind: SaveKind; bytes: number }
interface Row { id: string; kind: SaveKind; file: Uint8Array<ArrayBuffer> }

const DATABASE = "sands-of-dominion";
export const AUTO_SLOTS = 3;

const done = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
});
const settled = (transaction: IDBTransaction): Promise<void> => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
});

/** Saved games and campaign progress in this browser. Files and entries share one format, so export is a plain copy. */
export class SaveStore {
  #database: Promise<IDBDatabase> | undefined;

  #open(): Promise<IDBDatabase> {
    return (this.#database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 2);
      request.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion < 1) {
          // `entries` holds the details alone, so listing never reads megabytes of worlds.
          request.result.createObjectStore("entries", { keyPath: "id" });
          request.result.createObjectStore("files", { keyPath: "id" });
          request.result.createObjectStore("campaign");
        }
        if (oldVersion < 2) request.result.createObjectStore("conquest");
      };
      request.onsuccess = () => {
        // A newer version of the game in another tab must not wait for this one.
        request.result.onversionchange = () => { request.result.close(); this.#database = undefined; };
        resolve(request.result);
      };
      request.onerror = () => { this.#database = undefined; reject(request.error ?? new Error("IndexedDB is unavailable")); };
    }));
  }

  /** Saved matches, newest first. */
  async list(): Promise<SaveEntry[]> { return (await this.#entries()).filter((entry) => entry.kind !== "map"); }
  /** Maps from the editor, newest first. */
  async maps(): Promise<SaveEntry[]> { return (await this.#entries()).filter((entry) => entry.kind === "map"); }
  async entry(id: string): Promise<SaveEntry> {
    const entry = (await this.#entries()).find((one) => one.id === id);
    if (!entry) throw new Error(`No save ${id}`);
    return entry;
  }

  async #entries(): Promise<SaveEntry[]> {
    const entries = await done((await this.#open()).transaction("entries").objectStore("entries").getAll() as IDBRequest<SaveEntry[]>);
    return entries.sort((a, b) => b.savedAt - a.savedAt);
  }

  async save(details: SaveDetails, world: Uint8Array, kind: SaveKind = "manual", id?: string): Promise<SaveEntry> {
    return this.#put(id ?? (await this.#slot(kind)), kind, await pack(details, world), details);
  }

  /** The engine's bytes for a save. Throws `SaveError` when the file is damaged. */
  async load(id: string): Promise<Uint8Array<ArrayBuffer>> { return unpack(await this.export(id)); }

  async export(id: string): Promise<Uint8Array<ArrayBuffer>> {
    const row = await done((await this.#open()).transaction("files").objectStore("files").get(id) as IDBRequest<Row | undefined>);
    if (!row) throw new Error(`No save ${id}`);
    return row.file;
  }
  /** Checks a file from disk fully before storing it. */
  async import(file: Uint8Array<ArrayBuffer>): Promise<SaveEntry> {
    await unpack(file);
    const details = readDetails(file);
    return this.#put(crypto.randomUUID(), details.editable ? "map" : "manual", file, details);
  }

  async rename(id: string, name: string): Promise<void> {
    const { id: _, kind, bytes: __, ...details } = await this.entry(id);
    await this.#put(id, kind, await pack({ ...details, name }, await this.load(id)), { ...details, name });
  }
  async remove(id: string): Promise<void> {
    const transaction = (await this.#open()).transaction(["entries", "files"], "readwrite");
    transaction.objectStore("entries").delete(id);
    transaction.objectStore("files").delete(id);
    await settled(transaction);
  }

  /** Finished missions, each with the best time in ticks where that is known. */
  async campaignProgress(): Promise<Map<string, number | undefined>> {
    const store = (await this.#open()).transaction("campaign").objectStore("campaign");
    const [missions, results] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
    // Before times were kept, the day of the victory stood here.
    return new Map(missions.map((mission, i) => [mission as string, (results[i] as { ticks?: number }).ticks]));
  }
  async completeMission(mission: string, ticks?: number): Promise<void> {
    const transaction = (await this.#open()).transaction("campaign", "readwrite");
    const store = transaction.objectStore("campaign");
    const before = ((await done(store.get(mission))) as { ticks?: number } | undefined)?.ticks;
    const times = [before, ticks].filter((time) => time !== undefined);
    store.put(times.length ? { ticks: Math.min(...times) } : {}, mission);
    await settled(transaction);
  }

  /** The war for Arabia. There is one at a time. */
  async war(): Promise<{ id: string; bytes: Uint8Array<ArrayBuffer> } | undefined> {
    return done((await this.#open()).transaction("conquest").objectStore("conquest").get("war") as IDBRequest<{ id: string; bytes: Uint8Array<ArrayBuffer> } | undefined>);
  }
  async keepWar(id: string, bytes: Uint8Array): Promise<void> {
    const transaction = (await this.#open()).transaction("conquest", "readwrite");
    transaction.objectStore("conquest").put({ id, bytes }, "war");
    await settled(transaction);
  }

  async #slot(kind: SaveKind): Promise<string> {
    if (kind === "manual" || kind === "map") return crypto.randomUUID();
    if (kind === "quick") return "quick";
    const autos = (await this.list()).filter((entry) => entry.kind === "auto");
    for (let i = 1; i <= AUTO_SLOTS; i++) if (!autos.some((entry) => entry.id === `auto-${i}`)) return `auto-${i}`;
    return autos.at(-1)!.id;
  }
  async #put(id: string, kind: SaveKind, file: Uint8Array<ArrayBuffer>, details: SaveDetails): Promise<SaveEntry> {
    const entry: SaveEntry = { ...details, id, kind, bytes: file.length };
    const transaction = (await this.#open()).transaction(["entries", "files"], "readwrite");
    transaction.objectStore("entries").put(entry);
    transaction.objectStore("files").put({ id, kind, file } satisfies Row);
    await settled(transaction);
    return entry;
  }
}
