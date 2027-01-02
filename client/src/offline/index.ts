const worker = (): ServiceWorkerContainer | undefined => (import.meta.env.PROD ? navigator.serviceWorker : undefined);

/** Lets the page itself open without a network. */
export function keepPage(): void {
  void worker()?.register("/offline.js").catch(() => undefined);
}

/** Called once somebody plays. Tens of megabytes are too much for a visitor who only looks, and for whoever pays by the megabyte. */
export function keepGame(): void {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!connection?.saveData) void worker()?.ready.then(({ active }) => active?.postMessage("play"));
}
