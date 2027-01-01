# Bloodshot pipeline

[Bloodshot](https://github.com/anomalyco/bloodshot) renders effects and exports models while we build the game.
Players never need it. Verified at commit `3dcc318`, which targets Blood 0.0.30.

```mermaid
flowchart LR
  plumes[studio/particles] -->|fluid solve, CPU path tracer| exr[linear EXR stills] --> pack[pack_plumes.py] --> webp[client/public/sprites]
  models[studio/models] -->|--export-glb| glb[client/public/models]
```

## Linux setup

- Clang 19 or newer, for C23 `#embed`. Ubuntu 24.04's Clang 18 fails; `clang-20` works.
- `wgpu-native` 29.0.1.1 in `~/.local/opt/wgpu-29`, and the packages in Bloodshot's `docs/setup.md`.
- Python with `numpy`, `Pillow` and `OpenEXR` for packing.
- `tools/asset-pipeline/env.sh` holds the locations.

## What works without a Mac

| Capability | Linux, no GPU |
|---|---|
| Stills, 3D path tracing | Works on the CPU. A 128 px plume frame takes about 2 s |
| Basic `Plume3D` fluid solver | Works, but ignores smoke tint |
| `Plume3D.fire` and `Plume3D.dust` presets, `PlumeShape3D`, `PlumeLook3D` | Refused: Metal (macOS) only |
| Alpha in 3D stills | Not supported. We recover it from a white backdrop |
| `--export-glb` | Works. Instance names survive as node names |

## Conventions

- **Effects.** Smoke and dust sheets store coverage only, so the game's shader tints and lights them. Fire keeps its own
  colour. Each sheet has 32 frames at 16 fps; `plumes.json` describes them.
- **Models.** Every part is an instance named after a game material (`stone`, `wood`, `cloth`). The client replaces the
  preview material by that name. One tile is 2 m.
