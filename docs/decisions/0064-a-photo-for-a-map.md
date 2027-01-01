# 0064: The map is a photo of the land

**Status:** accepted, 2027-01-02.

**Decision.** The small map shows the world as the renderer draws it. `client/src/renderer/aerial.ts` photographs the whole map
straight from above with the scene that is already loaded, at 512×512, and `Minimap.tsx` lays over it what a player may know:

- Land that nobody has explored is a dark chart with only relief and rivers, which the start of a match gives away anyway.
  Nothing that stands there is drawn.
- Explored land out of sight is the photo under a shade. Both borders are soft.
- Buildings keep the color of their owner over the real roofs, and units are outlined signs, so nobody depends on the picture.

A photo is taken when buildings or ground have changed, at the earliest 8 seconds after the last one and later on slow
computers: 40 times as long as the last photo took. Until the first one exists, and where the workbench has no renderer, the
map paints the ground itself.

What goes on is gathered by `client/src/ui/hud/happenings.ts` from the same view that everything else reads: fights from
soldiers who strike or shoot, fires from burning buildings, and news from the engine's events. Blows closer together than 16
tiles are one battle. Each is a mark on the map. What concerns the viewer also turns the frame of the map red, and while it is
outside the view, a round button at the edge of the screen points to it and moves the camera there.

The rulers are people from the same pipeline as the soldiers. `studio/characters/rulers.py` dresses, lights and draws them into
`client/public/rulers`, in place of portraits drawn as vector shapes.

**Why.** Flat colors looked like another game than the one on screen, and a battle was a few red dots among others. A photo needs
no second set of art and follows every new wall.

**Alternatives.** Painted textures per kind of ground: a second look to maintain, still without buildings and trees. Drawing the
scene from above in every frame: a second full picture for 200 pixels of map. A mark for every blow: a battle of 200 soldiers
would cover the map.

**Consequences.** The photo knows more than the player, so only the map may show it, under its mask. A new kind of building or
ground appears on the map without further work. A new ruler is a function in `rulers.py`.
