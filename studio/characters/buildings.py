"""The pictures of buildings in lists and panels: the models that stand in the world, photographed.
Usage: python buildings.py <out folder> [<name>...] [--samples 64] [--size 160]"""
import argparse
import math
import sys
from pathlib import Path

import bpy
import bmesh
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

sys.path.insert(0, str(Path(__file__).parent))
import fabric
from orders import picture
from things import block

MODELS = Path(__file__).parents[2] / "client/public/models"
TILE = 2.0
# What is drawn across the land tile by tile, and has a model for the sides without a neighbour.
RUNS = ("palisade", "sandstone_wall", "reinforced_wall", "trench", "barricade", "irrigation_canal", "aqueduct", "pitch_ditch")
CORES = {"sandstone_wall": "stone", "reinforced_wall": "stone_dark"}
# What lies so low that it has to be looked into. The trench is also drawn deeper than it is.
FLAT = ("trench", "irrigation_canal", "pitch_ditch", "spikes")


def masonry(name, light, dark, row, rough=0.9):
    """Courses of blocks, large enough to be seen on a picture the size of a thumb."""
    m = fabric.Mix(name)
    uv = m.tree.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "blocks"
    wall = m.node("ShaderNodeTexBrick", Vector=uv.outputs[0], Color1=light, Color2=dark, Mortar=tuple(c * 0.3 for c in dark), Scale=1.0)
    for key, value in (("Mortar Size", row * 0.07), ("Mortar Smooth", 0.3), ("Brick Width", row * 2), ("Row Height", row)):
        wall.inputs[key].default_value = value
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(1.3, 6), 0.4, 0.75), 0.4), wall.outputs[0], tuple(c * 0.5 for c in dark))
    return m.done(tone, rough, 0.0, m.bump(wall.outputs[1], -0.7, row * 0.12, m.bump(m.noise(4, 8, rough=0.7), 0.5, 0.05)))


def rough(name, light, dark, scale, deep, stretch=(1, 1, 1), shine=0.95):
    """Anything grown, strewn or smeared: two tones in lumps."""
    m = fabric.Mix(name)
    grain = m.noise(scale, 6, m.node("ShaderNodeMapping", Vector=m.place(), Scale=stretch).outputs[0], 0.7)
    return m.done(m.blend(m.ramp(grain, 0.35, 0.65), dark, light), shine, 0.0, m.bump(grain, 0.9, deep))


def dress(row, metal):
    """The models carry only the names of their materials. These are the ones of the world, in the light of a studio."""
    plank = fabric.wood
    made = {
        "stone": lambda n: masonry(n, (0.44, 0.255, 0.1), (0.27, 0.145, 0.052), row), "stone_dark": lambda n: masonry(n, (0.2, 0.108, 0.048), (0.12, 0.062, 0.027), row),
        "plaster": lambda n: rough(n, (0.58, 0.385, 0.185), (0.4, 0.24, 0.1), 1.6, 0.03), "rock": lambda n: rough(n, (0.36, 0.24, 0.12), (0.16, 0.1, 0.05), 2.2, 0.2),
        "wood": lambda n: plank(n, (0.24, 0.125, 0.052)), "wood_dark": lambda n: plank(n, (0.1, 0.05, 0.022)), "trunk": lambda n: plank(n, (0.16, 0.095, 0.045)),
        "thatch": lambda n: rough(n, (0.5, 0.3, 0.09), (0.18, 0.095, 0.028), 9, 0.08, (1, 1, 0.15)), "wheat": lambda n: rough(n, (0.72, 0.42, 0.075), (0.4, 0.2, 0.03), 7, 0.02),
        "tile": lambda n: masonry(n, (0.025, 0.23, 0.28), (0.014, 0.13, 0.175), row * 0.7, 0.35), "foliage": lambda n: rough(n, (0.17, 0.27, 0.035), (0.04, 0.085, 0.012), 5, 0.15),
        "dirt": lambda n: rough(n, (0.27, 0.15, 0.065), (0.15, 0.08, 0.035), 3, 0.1), "water": lambda n: fabric.plain(n, (0.01, 0.2, 0.24), 0.08),
        "metal": metal, "brass": lambda n: fabric.brass(n), "glow": lambda n: fabric.glow(n, (1, 0.35, 0.05), 3),
        "cloth": lambda n: rough(n, (0.62, 0.45, 0.26), (0.42, 0.28, 0.14), 3, 0.03), "team": lambda n: rough(n, (0.45, 0.02, 0.014), (0.26, 0.01, 0.008), 3, 0.03),
        "leather": lambda n: fabric.leather(n, (0.15, 0.07, 0.03)), "hide": lambda n: fabric.leather(n, (0.22, 0.115, 0.05)),
    }
    done = {}
    for ob in bpy.data.objects:
        for slot in ob.material_slots:
            name = slot.material.name.split(".")[0]
            slot.material = done.get(name) or done.setdefault(name, made[name](name))


def part(ob, rng):
    """Walls of the models lie in one another and leaves have two sides in one place, which turns both black in a picture
    made of rays. One side is enough, and a few millimetres between every two pieces."""
    mesh, seen, twice = bmesh.new(), set(), []
    mesh.from_mesh(ob.data)
    for face in mesh.faces:
        place = frozenset(tuple(round(c, 3) for c in v.co) for v in face.verts)
        if place in seen:
            twice.append(face)
        seen.add(place)
    bmesh.ops.delete(mesh, geom=twice, context="FACES")
    mesh.to_mesh(ob.data)
    mesh.free()
    if "custom_normal" in ob.data.attributes:
        # They may belong to the side that was taken away. Which faces are smooth is written down elsewhere too.
        ob.data.attributes.remove(ob.data.attributes["custom_normal"])
    edges, count = np.empty(len(ob.data.edges) * 2, int), len(ob.data.vertices)
    ob.data.edges.foreach_get("vertices", edges)
    edges = edges.reshape(-1, 2)
    pieces, piece = connected_components(coo_matrix((np.ones(len(edges)), edges.T), (count, count)), False)
    at, normal = np.empty(count * 3), np.empty(count * 3)
    ob.data.vertices.foreach_get("co", at)
    ob.data.vertices.foreach_get("normal", normal)
    ob.data.vertices.foreach_set("co", at + normal * np.repeat(rng.uniform(0, 0.012, pieces)[piece], 3))


def unwrap(ob):
    """Courses run level around every wall, and up the slope of every roof."""
    layer = ob.data.uv_layers.new(name="blocks")
    size = len(ob.data.loops)
    at, index, normal = np.empty(len(ob.data.vertices) * 3), np.empty(size, int), np.empty(len(ob.data.polygons) * 3)
    ob.data.vertices.foreach_get("co", at)
    ob.data.loops.foreach_get("vertex_index", index)
    ob.data.polygons.foreach_get("normal", normal)
    at, normal = at.reshape(-1, 3)[index], np.repeat(normal.reshape(-1, 3), [p.loop_total for p in ob.data.polygons], axis=0)
    flat = np.abs(normal[:, 2]) > 0.9
    along = np.where(np.abs(normal[:, 0]) > np.abs(normal[:, 1]), at[:, 1], at[:, 0])
    layer.data.foreach_set("uv", np.c_[np.where(flat, at[:, 0], along), np.where(flat, at[:, 1], at[:, 2])].ravel())


def stand(name, at=(0, 0), turn=0.0, scale=(1, 1, 1)):
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
    for ob in bpy.context.selected_objects:
        if not ob.parent:
            ob.rotation_mode = "XYZ"
            ob.rotation_euler.z += math.radians(turn)
            ob.location.x += at[0] * TILE
            ob.location.y += at[1] * TILE
            ob.scale = scale


def crop(wide, count=7000, seed=4):
    """Ripe wheat in rows, each stalk leaning its own way under the weight of its ear."""
    rng = np.random.default_rng(seed)
    foot = rng.uniform(-wide / 2, wide / 2, (count, 2))
    foot[:, 1] = np.round(foot[:, 1] / 0.5) * 0.5 + rng.normal(0, 0.07, count)
    foot = foot[~((foot[:, 0] < -wide * 0.2) & (foot[:, 1] > wide * 0.2))]
    tall, lean, turn = rng.uniform(0.75, 1.15, len(foot)), rng.normal(0, 0.16, (len(foot), 2)), rng.uniform(0, math.pi, len(foot))
    side = np.c_[np.cos(turn), np.sin(turn)]
    at = np.stack([np.c_[foot + side * w + lean * h, tall * h] for w, h in ((-0.02, 0), (0.02, 0), (0.035, 0.6), (-0.035, 0.6), (0.06, 0.75), (-0.06, 0.75), (0, 1))], 1)
    mesh = bpy.data.meshes.new("crop")
    first = np.arange(len(foot)) * 7
    mesh.from_pydata(at.reshape(-1, 3).tolist(), [], [[int(f) + k for k in face] for f in first for face in ((0, 1, 2, 3), (3, 2, 4, 5), (5, 4, 6))])
    mesh.materials.append(bpy.data.materials.new("wheat"))
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("crop", mesh))


def build(name):
    if name == "postern":
        # Nobody would know it from a wall, were it not open and between two pieces of one.
        for x, piece in ((-1, "sandstone_wall"), (0, name), (1, "sandstone_wall")):
            stand(piece, (x, 0))
            for side in (90, -90) + ((180,) if x < 0 else (0,) if x > 0 else ()):
                stand(f"{piece}_edge", (x, 0), side)
        return
    if name not in RUNS:
        stand(name)
        # The world plants these itself, tile by tile.
        if name == "wheat_farm":
            crop(4.6 * TILE)
        if name == "orchard":
            for x in range(4):
                for y in range(4):
                    stand("fruit_tree", (x - 1.5, y - 1.5), x * 77 + y * 131, (0.75, 0.75, 0.75))
        return
    size = (1, 1, 3) if name == "trench" else (1, 1, 1)
    for x in (-1, 0, 1):
        stand(name, (x, 0), 0, size)
        for side in (90, -90) + ((180,) if x < 0 else (0,) if x > 0 else ()):
            stand(f"{name}_edge", (x, 0), side, size)
    if name in CORES:
        # The slope of the foot leaves cracks between tiles, through which the hollow inside would show.
        block("core", (3 * TILE - 0.06, TILE - 0.06, 3), (0, 0, 0), bpy.data.materials.new(CORES[name]))


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*")
    options.add_argument("--samples", type=int, default=64)
    options.add_argument("--size", type=int, default=160)
    args = options.parse_args()
    for name in args.names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        build(name)
        bpy.context.view_layer.update()
        solid = [ob for ob in bpy.data.objects if ob.type == "MESH"]
        rng = np.random.default_rng(1)
        for ob in solid:
            part(ob, rng)
            unwrap(ob)
        # In the world the same surface is the shine of pitch.
        metal = (lambda n: fabric.plain(n, (0.006, 0.005, 0.004), 0.16)) if name == "pitch_ditch" else lambda n: fabric.steel(n, (0.3, 0.3, 0.32), 0.35, 0.3)
        dress(max(max(ob.dimensions) for ob in solid) / 20, metal)
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.data.color, sun.data.angle = 4, (1, 0.88, 0.7), 0.03
        sun.rotation_euler = (math.radians(50), 0, math.radians(-8))
        bpy.context.scene.collection.objects.link(sun)
        picture(args.out / f"{name}.webp", args.size, args.samples, turn=-38, pitch=44 if name in FLAT else 24, exposure=-0.25)
        print("##", name, flush=True)
