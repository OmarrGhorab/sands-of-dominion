# Technical design

The choices that shape the code, and where each is explained. [ARCHITECTURE.md](ARCHITECTURE.md) has the pictures.

| Question | Answer | More |
|---|---|---|
| Language of the rules | Blood 0.0.30, compiled to a WebAssembly module without imports | [0001](decisions/0001-phase-0-technology.md), [BLOOD_INTEGRATION](BLOOD_INTEGRATION.md) |
| State | Parallel tables indexed by slot, integers only, one seeded generator | [ECS_DESIGN](ECS_DESIGN.md) |
| Boundary | Commands in, per-viewer views out, as `i32` words with a generated layout | [SIMULATION_DESIGN](SIMULATION_DESIGN.md) |
| Time | 20 ticks a second, 10 views a second, rendering as fast as the screen | |
| Routes | One shared distance field per goal, on two layers: ground and wall tops | `engine/src/sim/navigation.blood` |
| Fog | Applied in the engine when a view is written, so it holds online too | |
| Drawing | Three.js, WebGPU with WebGL 2 as fallback, one instanced draw per model | [0020](decisions/0020-rendering.md) |
| Interface | Preact and signals over the canvas, own components only | [0030](decisions/0030-preact-for-the-interface.md) |
| Text | Every string in `client/src/localization`, English and Arabic, checked for gaps by a test | [0031](decisions/0031-fonts-and-digits.md) |
| Sound | Voices, world sounds and music are files, loaded when first needed; signals of the interface are synthesized | [0070](decisions/0070-voices-and-recorded-sound.md) |
| Video of the best moment | Filmed from the record of the match after it ended, on the player's computer | [0120](decisions/0120-the-best-moment-as-a-video.md) |
| Online | The server simulates; clients get deltas of their own view | [NETWORK_PROTOCOL](NETWORK_PROTOCOL.md), [0041](decisions/0041-view-deltas.md) |
| Saves and maps | One file format with a checksum | [0033](decisions/0033-save-files.md), [0038](decisions/0038-maps-are-saves.md) |
| Crash | Resume from the last checkpoint and the command log, only on the same rules | [0042](decisions/0042-crash-recovery.md) |

## Trust

- The engine checks every command as if a stranger sent it. The client's checks exist only to explain.
- A WebAssembly instance has limits on memory and on work per call. Breaking one ends that match alone.
- Passwords are Argon2id. Session tokens are stored as hashes and travel in cookies that scripts cannot read.
- Each address and each account has limits on requests, messages and sign-ins.

## Versions

`abi` in `shared/schemas/interface.json` changes with the binary layout; the client, the server and the module compare it
on start. The hash of the module identifies the rules. Replays and interrupted matches run only on the rules they began with.

## Known limits

- Blood is pre-alpha. We pin the version, and CI installs exactly that one.
- At most 6,000 units and ten realms in a world.
- Growth of the server means a larger machine or separate regions, not more processes behind one queue.
