# 0020: How the world is drawn

**Status:** accepted, 2027-01-01

The target is 2,000 soldiers, 1,000 villagers and 500 buildings at 60 FPS, in WebGPU and WebGL 2 from one code base.

**Decisions**

- **One geometry and one material per model.** Game materials are a number in the vertex, looked up in a table. A tower, a
  catapult or a palm is one instanced draw. Parts (`arm`, `sails`) carry a motion code and pivots, and the vertex shader
  poses them. People and animals have skeletons, read in the same way from a picture of bone matrices
  ([0050](0050-characters-in-blender.md)). There are no per-unit scene objects.
- **Detail textures are painted at start-up** (`detail.ts`, about half a second of CPU) instead of being downloaded or computed per
  pixel. Mipmaps keep them still when zoomed out.
- **The ground is one chunk mesh** placed many times and shaped by a height texture. A changed tile changes a few texels. The CPU reads the
  same numbers, so feet, picks and pixels agree.
- **Positions ease from where a unit is on screen** to its newest reported position, over the measured time between views.
- **Particles are formulas.** The CPU writes a puff once; the vertex shader flies it.
- **Occlusion is baked**: rays per model vertex at load, and a blurred footprint on the ground. No screen-space pass.
- **A camera without perspective**, close to the land and fixed in its direction ([0072](0072-close-to-the-land.md)). Whoever allows
  it in the settings turns it: Q and E go on to the next quarter, and the middle mouse button or two fingers stop anywhere. The tilt
  is a setting between 28 and 65 degrees above the horizon: flatter hides the land behind its own hills, steeper shows only roofs.
- **Less detail from high up.** The camera has no perspective, so everything on screen is equally far away and the zoom alone
  decides. Below 0.45 (0.7 at the lowest level, never at the highest) buildings and plants use coarse copies (`coarse.ts`), made in the browser from the full model: points in
  one cell of 0.3 m become one, and every second leaf goes while the others grow. Nothing more to download or to keep in step.
- **Levels are sets of numbers** (`game/quality.ts`): sharpness, shadows, smoke, plants and the zoom for coarse models. A player's own
  choice is such a set too, so nothing else knows about levels. Automatic starts at medium and gives up sharpness first.
- **A stand-in shape** covers a model that has not loaded.
- **A lost device** rebuilds all layers on the same canvas from the kept tiles and the last view.

**Assumptions about views**, to check against the engine: `hp`, `progress`, `work`, `fire` and `morale` run from 0 to 255;
`carrying` is a good id with 0 for nothing; rotation turns clockwise from a front facing south; `Unit.z` matters only with the `on_wall` flag.

**Consequences.** A new game material is a row in `palette.ts`; a new moving part is a rule in `motion.ts`. Everything in
one material means a longer shader, so keep branches out of it.
