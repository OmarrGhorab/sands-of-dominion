/**
 * The service worker: the game starts and plays again without a network. Built files carry their content in their name and are
 * taken from the store. Everything else is asked for again, and the store only answers when nobody else does.
 */
export {};
declare const self: ServiceWorkerGlobalScope;
/** The files of this build, and a mark of the content of every other file it may ask for. Filled in by `vite.config.ts`. */
declare const __FILES__: readonly string[];
declare const __OTHERS__: Readonly<Record<string, string>>;

const files = new Set(__FILES__);
const store = (): Promise<Cache> => caches.open("sod");
/** A file is the same whoever asks for it, whatever the server says it varies by. */
const SAME = { ignoreVary: true };
/** Where the store keeps the marks of what it holds. */
const MARKS = "/offline.json";

self.addEventListener("install", (event) => event.waitUntil(store().then((cache) => cache.addAll([...files, "/"]))));

// Runs once no page of the build before is open any more, so its files can go.
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  const cache = await store();
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith("/assets/") && !files.has(pathname)) await cache.delete(url);
  }
  await self.clients.claim();
})()));

/** Somebody plays. Fetches what that match did not need, and what has changed since, one file after the other. */
self.addEventListener("message", (event) => event.waitUntil((async () => {
  const cache = await store();
  const marks = ((await (await cache.match(MARKS))?.json()) ?? {}) as Record<string, string>;
  for (const [path, mark] of Object.entries(__OTHERS__)) {
    if (marks[path] === mark) continue;
    try { await cache.add(path); } catch { continue; }
    marks[path] = mark;
    await cache.put(MARKS, Response.json(marks));
  }
})()));

self.addEventListener("fetch", (event) => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  // The game server answers for itself. Part of a file is no file to keep.
  if (request.method !== "GET" || origin !== location.origin || /^\/(api|ws)\b/.test(pathname) || request.headers.has("range")) return;
  // Every address opens the one page.
  const key = request.mode === "navigate" ? "/" : request;
  event.respondWith((async () => {
    const cache = await store();
    const kept = await cache.match(key, SAME);
    if (kept && files.has(pathname)) return kept;
    try {
      const fresh = await fetch(request);
      if (fresh.ok) event.waitUntil(cache.put(key, fresh.clone()));
      return fresh;
    } catch (error) {
      if (kept) return kept;
      throw error;
    }
  })());
});
