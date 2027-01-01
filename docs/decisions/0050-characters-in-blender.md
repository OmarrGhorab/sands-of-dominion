# 0050: Characters are made in Blender, and skinned

**Status:** accepted, 2027-01-01. Replaces the people and riders of [0010](0010-models-in-blood.md); buildings, engines of
war, scenery and effects stay as they are.

**Context.** People built from rigid parts in Blood and Bloodshot read as toys: no faces, no cloth that bends, limbs that
turn like hinges. The signed-distance modeler has no skeleton, no weights and no hair, and its tracer cannot bake pictures
onto a mesh. Realistic people need all of these. The project brief allows Blender where more 3D modeling is needed.

**Decision.** `studio/characters` builds every person, rider, horse and camel with Blender as a Python library:

- Bodies start from the MakeHuman base mesh (CC0). Clothes, armor and weapons are computed over the body; horses, camels,
  goats and gazelles are modelled from scratch, all in code.
- Faces (`face.py`) are MakeHuman's shape targets in our own mix. Creases are lines in space, snapped to the skin and painted
  into a height picture over the body's texture layout; redness, oil and stubble are attributes of the mesh. Hairs start on
  the skin, and the ones that would cross cloth or mail are removed after dressing.
- Cloth is simulated with our own solver (`cloth.fall`, `cloth.settle`): a few seconds per garment from fixed seeds, so the
  same code always gives the same folds. Blender's cloth let robes slip through legs and took minutes. A rider's robe falls
  over saddle and animal first and is then taken back to the standing body it was sewn on (`seat.py`). Headcloths are
  cut as one flat piece, gathered under the cords, and fall the same way over somebody whose arms hang down.
- People walk, run, stand and fall as recorded people did (CMU Graphics Lab Motion Capture Database). Blows are staged as
  moments that arms and legs reach for. Gaits of animals are built from the order their feet land in.
- Small flames come from `fire.py`, a gas solver of our own: fuel leaves a wick, burns where it meets air, and its soot glows by
  its heat. Bloodshot's fire preset only runs on macOS, its CPU plume is too coarse for a flame as large as a hand, and
  Blender's fluid solver stops in the first step of the Python package. Pictures of characters and the sheet
  `client/public/sprites/flame.webp` use the same computed gas. Large fires keep Bloodshot's sheet.
- `bake.py` shrink-wraps each character into one mesh of about 6,000 triangles with two coarser levels, paints what was lost
  into three pictures, and stores every clip as rows of bone matrices.
- The client reads the rows in the vertex shader, so all soldiers of one kind are still one draw call per level of detail.

**Consequences.** Characters need Blender 5.3 to rebuild, not to play. Distance covered drives the legs, so feet do not slide.
Blows start drawn back because the simulation decides a hit when the blow begins. Pictures and clips are loaded per kind when
it first appears; until then a simple shape stands in.
