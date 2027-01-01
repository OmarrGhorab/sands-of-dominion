# Working on Sands of Dominion

Read `docs/SIMULATION_DESIGN.md` before touching anything that crosses the engine boundary, and the doc for your area.

## Rules

- Game rules live only in `engine/` (Blood). The client and server never compute a resource, damage or ownership result.
- `data/*.json` and `shared/schemas/interface.json` are the source for ids, balance and binary layouts. Regenerate with
  `node tools/code-generation/generate.mjs`; never edit a `generated` file.
- Integers and the world's own generator only inside the simulation. No clock, no floats in game state.
- Never invent Blood syntax. Use `blood guide <topic>`, `blood map --sig 'std.*'` and the checkout's own code.
- The interface uses our own components in `client/src/ui/components`. No native selects, sliders, dialogs, checkboxes,
  tooltips or scrollbars on screen. Every player-facing string goes through localization, in English and Arabic.
- No fake buttons. A control that does nothing is not merged.
- Don't claim a measurement that wasn't taken. Say which machine.
- Use assets we made or whose license allows it. Credit them in `assets/CREDITS.md`.
- Comments say why, not what. Delete dead code. Prefer the smallest change that solves the problem.

## Check before a pull request

| Area | Commands |
|---|---|
| Engine | `cd engine && blood check && blood lint && blood test`, then `tools/scripts/build-engine.sh` |
| Client | `cd client && npm run check && npm test && npm run build && npm run e2e` |
| Server | `cd server && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` |
| Contract | `node tools/code-generation/generate.mjs --check` |

Every change goes through a pull request. Merge with `tools/scripts/merge-pr.sh <number>`, which refuses unless CI passed.
