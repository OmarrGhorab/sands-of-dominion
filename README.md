# Sands of Dominion

A medieval real-time strategy and castle-building game that runs in the browser.

The rules run in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly and shared by the browser and the
server. The client is TypeScript and Three.js. The server is Rust.

**Status:** Phase 0 (technology integration). There is no game to play yet. See [ROADMAP.md](ROADMAP.md).

## Run it

Needs Linux x86-64, Clang 16+ with `wasm-ld`, Node 22 and Rust stable.

```sh
tools/scripts/install-blood.sh && export PATH="$HOME/.blood/bin:$PATH"
tools/scripts/build-engine.sh
cd client && npm ci && npm run dev
```

## Test it

```sh
(cd engine && blood check && blood lint && blood test)
(cd client && npm run check && npm test && npm run build && npm run e2e)
(cd server && cargo test)
```

## Layout

| Folder | Contents |
|---|---|
| `engine/` | Simulation rules in Blood |
| `client/` | Browser game |
| `server/` | Rust multiplayer server |
| `studio/` | Bloodshot sources for models and effects |
| `tools/` | Build scripts and the asset pipeline |
| `docs/` | Design and decisions |
