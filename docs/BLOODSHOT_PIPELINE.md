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

## Models

All models are Blood code in `studio/models`, one file per subject. `main.blood` lists them in `catalog()`; the name there
is the file name of the GLB. `kit.blood` is the modelling kit, `details.blood` the shared doors, windows and roofs.

```sh
source tools/asset-pipeline/env.sh                       # BLOODSHOT_HOME points at the Bloodshot checkout
node tools/asset-pipeline/export_models.mjs              # builds, writes every GLB and models.json, removes stale ones
node tools/asset-pipeline/check_models.mjs --list        # footprints, budgets, materials, parts; prints sizes
node tools/asset-pipeline/contact_sheet.mjs out.png house well sandstone_wall+sandstone_wall_edge --columns 3
```

The export copies the sources into `src/examples/studies/sod_models` of the Bloodshot checkout and replaces what is there.
Building takes about 5 seconds and exporting about 2.

What a GLB holds:

- **Nodes** `<material>` for the fixed body and `<part>:<material>` for moving parts. All vertices are in model space; the
  pivots in `models.json` are too, so turn a part about its pivot without moving it first.
- **UVs in metres.** One unit is 1 m. V runs up walls and along wood grain. Masonry repeats every 1 m, in 0.5 m courses,
  and raised stones sit on that grid.
- **`COLOR_0`**, a linear tint that multiplies the material. It tells a blue dome from a plain one, a medic's robe from a
  nomad's, and darkens the foot of walls. 0.9 leaves a material as it is. On cloth, plaster and tiles a strong tint is a dye
  that hides the colour beneath, and the game turns red cloth blue on some buildings.
- **`foliage`** must be drawn from both sides: leaves are single triangles.

Bloodshot exports no metadata, so `Kit.begin` and `Kit.anchor` add tiny instances named `@pivot:…` and `@anchor:…`. The
export script moves them into `models.json` and drops them from the GLB. An anchor `flag` marks where the model's own
`flag` part is hoisted.
