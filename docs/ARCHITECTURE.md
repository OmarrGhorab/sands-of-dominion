# Architecture

One set of rules, written in Blood, runs in the browser and on the server. Everything else shows it or moves it.

## The system

```mermaid
flowchart TB
  subgraph browser[Browser]
    ui[Interface: Preact] --> link{{GameLink}}
    link -->|alone| worker[Web Worker with sod.wasm]
    link -->|online| net[Network client]
    worker --> views[Views]
    net --> views
    views --> ui
    views --> renderer[Renderer: Three.js, WebGPU or WebGL 2]
    worker --> idb[(IndexedDB: saves and maps)]
  end
  net <-->|WebSocket, binary| server
  subgraph machine[Server]
    server[Rust: rooms, queue, accounts] --> match[One thread per match: Wasmtime with sod.wasm]
    server --> pg[(PostgreSQL)]
    server --> redis[(Redis: limits)]
    server --> files[(Files, S3 or R2: replays, maps)]
  end
```

`GameLink` (`client/src/game/contract.ts`) is the seam: `send`, `inspect`, `checkBuild` and a stream of views. The renderer
and the interface cannot tell a local match from an online one.

## Blood in WebAssembly

```mermaid
sequenceDiagram
  participant H as Host: worker or server
  participant W as sod.wasm
  H->>W: sod_world_new(config)
  loop 20 times a second
    H->>W: sod_command(player, words)
    W-->>H: accepted, or the reason why not
    H->>W: sod_step(1)
  end
  loop 10 times a second
    H->>W: sod_view(viewer)
    W-->>H: packed records of what this viewer may see
  end
```

The module imports nothing, so it has no clock, no randomness and no files. See [BLOOD_INTEGRATION.md](BLOOD_INTEGRATION.md).

## The video of a match

```mermaid
flowchart LR
  record[Record of the match: start and commands] --> scan[Scout: what happened when, seen by this player]
  scan --> moment[Best moment]
  moment --> reel[The same seconds again, one view every tenth of a second]
  reel --> plan[Plan: seven cuts on the beat, a camera for each]
  plan --> picture[The renderer, one picture after another] --> film[MP4]
  reel --> sounds[What is heard, and the music] --> film
```

`scan` and `reel` run in a worker of their own (`client/src/highlights/worker.ts`) on the rules in `sod.wasm`, so nothing of a match
has to be filmed while it is played. The reasons are in [0120](decisions/0120-the-best-moment-as-a-video.md).

## Drawing a frame

```mermaid
flowchart LR
  view[View, 10 a second] --> ground[Height and splat textures]
  view --> tracks[Tracks: ease units between views]
  view --> sites[Building sites]
  tracks --> batches[One instanced draw per model]
  sites --> batches
  ground --> scene[Scene]
  batches --> shadow[Sun shadow pass] --> scene
  puffs[Particles by formula] --> scene
  marks[Selection, bars, orders] --> scene
  scene --> screen[Canvas]
```

Decisions behind it: [0020](decisions/0020-rendering.md).

## The server

```mermaid
flowchart LR
  socket[Socket task per connection] --> hub[Hub: rooms, parties, queue, chat]
  http[HTTP: sign-in, maps, saves, history] --> db[(PostgreSQL)]
  hub -->|starts| runner[Match thread]
  socket <-->|commands and views| runner
  runner --> recorder[Recorder: log, checkpoint, replay] --> db
  recorder --> store[(Object storage)]
  runner --> reel[Delayed reel for spectators] --> socket
```

One process owns all of it ([0040](decisions/0040-one-server-process.md)). A match that traps or runs out of its budget ends
alone.

## Keeping players together

```mermaid
sequenceDiagram
  participant A as Player A
  participant S as Server
  participant B as Player B
  A->>S: command 17
  S->>S: check it, apply it at the next tick
  S-->>A: reply 17: accepted
  S-->>A: what changed in A's view
  S-->>B: what changed in B's view, if B can see it
  B->>S: view received
  Note over S,B: a slow connection gets fewer views, never old ones
```

There is no prediction and no lockstep: clients hold no hidden state, so a modified client learns nothing that the fog
hides. The price is that an order shows its effect after one round trip; the interface marks it at once.

## Where things are deployed

```mermaid
flowchart LR
  player((Player)) -->|static files| cf[Cloudflare Workers assets]
  player -->|wss, https| caddy[Caddy: TLS]
  subgraph host[One Linux machine, Docker Compose]
    caddy --> server[sod-server]
    server --> pg[(PostgreSQL)]
    server --> redis[(Redis)]
    prom[Prometheus] --> server
    graf[Grafana] --> prom
  end
  server --> r2[(R2 or S3, optional)]
```

The same Compose file can serve the client too, so one machine is enough. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Folders

`engine/` rules, `client/` game, `server/` Rust workspace, `studio/` Blood sources of models and effects, `data/` balance,
`shared/schemas/` binary layouts, `tools/` generators and checks, `deployment/` Compose and scripts. Generated code is committed and CI
refuses it when it is out of date.
