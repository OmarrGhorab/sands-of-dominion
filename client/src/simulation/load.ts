import wasmUrl from "../../../build/sod.wasm?url";

export async function loadEngine(): Promise<ArrayBuffer> {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`The simulation did not load (${response.status})`);
  return response.arrayBuffer();
}

/** The name the server gives to these rules: the first 8 bytes of the module's SHA-256. */
export async function engineVersion(): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await loadEngine()));
  return [...hash.subarray(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
