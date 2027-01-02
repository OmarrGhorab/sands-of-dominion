# Testing strategy

The game runs the same simulation in every browser and on the server, so the first question of every test is whether the
rules give the same answer everywhere. What a player sees and clicks comes second, and is tested the way a player uses it.

```mermaid
flowchart BT
  rules[Rules: Blood tests in engine/src] --> sums[Same results in Node, browsers and Wasmtime: checksums]
  sums --> parts[Parts: Vitest in client/src, cargo test in server/crates]
  parts --> whole[Whole: Playwright against the built game, server tests against PostgreSQL and Redis]
  whole --> two[Two browsers playing each other through a real server]
```

## What is tested where

| Layer | Where | Runs | Catches |
|---|---|---|---|
| Rules | `engine/src/sim/*_tests.blood` | `blood test --release` | Wrong economy, combat, pathfinding, walls, win conditions. Tests with a `seed` run on many worlds |
| Same results everywhere | `engine/tests/checksums.json` | `node tools/testing/checksums.mjs` | Any change of a rule, wanted or not. `--write` pins new results and belongs in the same commit as the rule |
| Missions | `tools/testing/missions.mjs` | by itself, needs `build/sod.wasm` | A mission, the tutorial or survival that cannot be won any more. A computer steward plays them to the end |
| Castles to break | `tools/testing/siege.mjs` | by itself, needs `build/sod.wasm` | A castle of a lord that breaks the rules for castles, the easiest not falling, the hardest always falling |
| Balance | `tools/testing/balance.mjs` | by hand | A lord, a seat or a soldier that wins too often. Results are in [BALANCE](BALANCE.md) |
| Generated contract | `shared/schemas`, `data` | `node tools/code-generation/generate.mjs --check` | Blood, TypeScript and Rust reading different layouts |
| Models, figures | `client/public` | `check_models.mjs`, `check_figures.mjs` in `tools/asset-pipeline` | Missing models or clips, footprints, triangle budgets, broken weights |
| Client parts | `client/src/**/*.test.ts` | `npm test` | Save files, input, localization, view decoding, animation choices, townspeople who walk through walls or stay out in a battle, network messages |
| The game in a browser | `client/tests/game.spec.ts` | `npm run e2e` | Building, recruiting, sieges, saving, map editor and survival, played with mouse and keys |
| The war for Arabia in a browser | `client/tests/conquest.spec.ts` | `npm run e2e` | From the map into a battle and back: a castle that is won, one that is defended, a siege that is given up |
| Renderer | `client/tests/renderer.spec.ts` | `npm run e2e` | Both graphics interfaces draw the settlement, answer picks and release memory |
| Without a network | `client/tests/offline.spec.ts` | `npm run e2e` | After one match the game opens again and plays on another map with the network cut |
| As one file | `client/tests/packed.spec.ts` | `npm run e2e` | The packed game opened from the disk: a match, its pictures, saving, loading and the video of its best moment |
| The video of a match | `client/tests/clip.spec.ts` | `npm run e2e` | The results offer the best moment, the browser makes a video of 30 seconds with picture and sound, and making it can be stopped. Very few and very small pictures: `?clip=144x1` is the width and the pictures a second |
| Interface | `client/dev/interface.spec.ts` | `npm run e2e:interface` | Every window by mouse and keyboard, both languages, accessibility of every screen |
| Server | `server/crates` | `cargo test` inside `scripts/with-services.sh`, needs `build/sod.wasm` | Accounts, castles and their score, rooms, matches, ratings, rewards, reconnecting, crash recovery, limits, forged messages |
| Browser and server | `scripts/client-test.sh`, `scripts/play-test.sh` | inside `scripts/with-services.sh` | The browser's network code with the real server; ten players in one ranked match; two browsers in one match |
| Speed | `tools/testing/benchmark.mjs` | by hand | Ticks over budget. Results go into [PERFORMANCE_BUDGET](PERFORMANCE_BUDGET.md) with the machine |

## Rules for tests

- A fixed bug gets a test that failed before the fix.
- Test what players or other machines can observe, not private functions.
- No test is skipped or repeated until it passes. A test that fails now and then shows a race; find it.
- Time and chance come from the test: seeds in the simulation, a fixed clock in the client where a picture is compared.
- Server tests use real PostgreSQL and Redis, each test with a database of its own.

## Continuous integration

`.github/workflows/ci.yml` runs everything above except the benchmark and the balance matches on every pull request. `tools/scripts/merge-pr.sh`
refuses to merge unless all of it passed. CI machines have no graphics card, so the browser draws in software there: it proves
that pictures are drawn and answer clicks, and says nothing about frame rate.

## Not covered

- Frame rate and look on real graphics cards, Safari and Firefox on real devices.
- A full server in every check. It was filled once by hand, see [the numbers](NETWORK_PROTOCOL.md#a-full-server-with-the-real-engine).
- Touch on real phones and tablets. It is tested with an emulated one.
