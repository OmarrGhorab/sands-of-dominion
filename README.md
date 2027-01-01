# Sands of Dominion

A medieval real-time strategy and castle-building game that runs in the browser.

The rules run in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly and shared by the browser and the
server. The client is TypeScript and Three.js. The server is Rust.

**Status:** playable against the computer, with eight missions, a map editor, and online matches when a server runs. There
is no public server yet. See [ROADMAP.md](ROADMAP.md). `/?play` opens the demonstration settlement directly.

## Run it

Needs Linux x86-64, Clang 16+ with `wasm-ld`, Node 22 and Rust stable.

```sh
tools/scripts/install-blood.sh && export PATH="$HOME/.blood/bin:$PATH"
tools/scripts/build-engine.sh
cd client && npm ci && npm run dev
```

## Test it

```sh
(cd engine && blood check && blood lint && blood test --release)
node tools/testing/checksums.mjs
(cd client && npm run check && npm test && npm run build && npm run e2e)
(cd server && scripts/with-services.sh cargo test --workspace --all-features)
```

[TESTING_STRATEGY](docs/TESTING_STRATEGY.md) says what each of them proves. Open work is in [TASKS.md](TASKS.md).

## Layout

| Folder | Contents |
|---|---|
| `engine/` | Simulation rules in Blood |
| `client/` | Browser game |
| `server/` | Rust multiplayer server |
| `studio/` | Sources of models, effects and characters |
| `tools/` | Build scripts and the asset pipeline |
| `docs/` | Design and decisions. Start with [ARCHITECTURE](docs/ARCHITECTURE.md) |
