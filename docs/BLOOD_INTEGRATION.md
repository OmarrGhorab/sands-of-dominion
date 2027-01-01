# Blood integration

The simulation is written in [Blood](https://github.com/anomalyco/blood), pinned to **0.0.30** in
`tools/scripts/install-blood.sh` (version and SHA-256). Blood is pre-alpha and promises no backward
compatibility before 1.0.

```mermaid
flowchart LR
  src[engine/src/*.blood] -->|blood build, wasm32-unknown-unknown| wasm[build/sod.wasm]
  wasm --> worker[Browser: dedicated Web Worker]
  wasm --> node[Node: unit tests]
  wasm --> wasmtime[Server: Wasmtime]
  worker & node & wasmtime --> sums{{same checksums}}
```

## Verified on 2027-01-01

| Check | Result |
|---|---|
| Install, `check`, `lint`, `test` on Linux x86-64 | Works (needs Clang 16+ and `wasm-ld`) |
| WebAssembly module | 33 KB, 14 KB gzipped, no host imports |
| Exported functions | `@export("sod_*")`; `u64` arrives in JavaScript as a signed `BigInt` |
| Linear memory | `mut [i32]` parameters cross as pointer and length; scratch comes from `blood_alloc` |
| Same module in Node 22, Chromium 159, Wasmtime 52 | Identical checksums at ticks 1, 100, 500 and 1000 |

Movement benchmark: 3,000 units with neighbour avoidance on 128 × 128 tiles, one tick, on a shared 4-core cloud VM
(not the brief's reference hardware). These are Phase 0 numbers, taken with a small trial engine that the game has since
replaced. The same guarantee is now checked on the real rules: `engine/tests/checksums.json` holds the expected results,
and `tools/testing/checksums.mjs` (Node), the client's tests and the server's tests (Wasmtime) all compare against it.

| Host | Median | 99th percentile |
|---|---|---|
| Node 22 | 0.50 to 0.64 ms | 0.62 to 0.81 ms |
| Chromium worker | 0.7 ms | 0.9 ms |
| Wasmtime, fuel metering on | 0.56 ms | 0.75 ms |

The brief's target is under 25 ms per tick.

## Rules we rely on

- **State.** Blood has no mutable globals. A world lives in `std.hot` behind an opaque `u64` handle.
- **Traps end the instance.** Integer overflow and bounds checks are on. After a trap the instance refuses further
  calls, so a host discards it. The server gives every match its own instance, memory cap and fuel per tick.
- **Integers only.** Game state uses integer positions (1024 per tile). Nothing in the simulation reads a clock.
- **Exports need a root.** A `cdylib` keeps only what its entry reaches, so `sod.wasm.root` calls every export.

## Limits

- One thread in WebAssembly. Parallelism comes from separate workers or server threads, one world each.
- Values passed through a closure given to `std.hot.try_with_box` can't change the caller's locals. Snapshot export
  therefore takes the world out of its box and puts it back.
