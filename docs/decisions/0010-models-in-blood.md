# 0010: How the models are built

- **One kit, no textures in the files.** Models carry geometry, metric UVs and a vertex tint. The renderer owns the
  materials, so all models share about twenty of them and weigh under 10 MB together.
- **Extra material `rock`.** Natural rock must not show masonry, so boulders, deposits and cliffs use `rock`, not `stone`.
- **Domes are tinted plaster.** `tile` is for roof tiles and pottery. The blue of a dome comes from its tint.
- **Edges for more than walls.** `trench` and `irrigation_canal` also have an `_edge`, so that their banks join up like
  the walls do.
- **Flags belong to their model.** A building with a flagpole has its own `flag` part in the player's colour. The anchor
  tells where it is; nothing has to be added there.
- **The medic has no cross or crescent.** Both are protected emblems. A green turban, a bag and a lamp mark the medic.
- **No people or animals of the house.** Since [0050](0050-characters-in-blender.md) they are skinned characters.
