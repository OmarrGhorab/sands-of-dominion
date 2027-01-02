"""The pictures on the buttons that give orders, to soldiers and to buildings.
Usage: python orders.py <out folder> [<name>...] [--samples 96] [--size 192]

Orders are things: blades, shields, a tower, a raised glove, and arrows of gilt bronze for every way that is walked.
Formations are the soldiers themselves, as `bake.py` left them in client/public/figures, drawn up on the ground."""
import argparse
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import gear
import look
import roster
from cloth import finish
from things import arc, arrow, book, cauldron, gateway, gauntlet, gilt, hammer, horn, masonry, pickaxe, purse, put, rubble, saif, scroll, slab, standard, torch, tower, trowel

FIGURES = Path(__file__).parents[2] / "client/public/figures"


# ── Soldiers ──

def figure(name, clip="idle", moment=0.0):
    """A baked soldier in one moment of a clip, as a mesh that can be shown many times."""
    data = (FIGURES / f"{name}.fig").read_bytes()
    size, = struct.unpack("<I", data[:4])
    head, body = json.loads(data[4:4 + size]), data[4 + size:]
    first, count = head["levels"][0]["vertices"]
    block = np.frombuffer(body, [("p", "<i2", 4), ("uv", "<u2", 2), ("b", "u1", 4), ("w", "u1", 4)], count, head["vertices"][0] + first * 20)
    start, size = head["levels"][0]["indices"]
    faces = np.frombuffer(body, "<u2", size, head["indices"][0] + start * 2).reshape(-1, 3)
    poses = np.frombuffer(body, "<f2", head["poses"][1] // 2, head["poses"][0]).reshape(-1, head["bones"], 3, 4)
    played = head["clips"][clip]
    bones = poses[played["first"] + int(moment * (played["count"] - 1))].astype(float)
    weights = block["w"] / block["w"].sum(1, keepdims=True)
    at = np.c_[block["p"][:, :3] / 8192, np.ones(count)]
    co = np.einsum("vb,vbij,vj->vi", weights, bones[block["b"]], at)
    mesh = bpy.data.meshes.new(f"{name}.{clip}.{moment}")
    mesh.from_pydata(np.stack([co[:, 0], -co[:, 2], co[:, 1]], -1).tolist(), [], faces.tolist())
    layer = mesh.uv_layers.new(name="atlas")
    corners = np.empty(len(mesh.loops), int)
    mesh.loops.foreach_get("vertex_index", corners)
    uv = block["uv"][corners] / 65535
    layer.data.foreach_set("uv", np.c_[uv[:, 0], 1 - uv[:, 1]].ravel())
    # Places are doubled along the borders of the picture, which would show as creases.
    _, same = np.unique(block["p"][:, :3], axis=0, return_inverse=True)
    mesh.shade_smooth()
    flat = np.cross(co[faces[:, 1]] - co[faces[:, 0]], co[faces[:, 2]] - co[faces[:, 0]])
    total = np.zeros((same.max() + 1, 3))
    for k in range(3):
        np.add.at(total, same.ravel()[faces[:, k]], flat)
    normal = total[same.ravel()]
    normal /= np.linalg.norm(normal, axis=1, keepdims=True).clip(1e-9)
    mesh.normals_split_custom_set_from_vertices(np.stack([normal[:, 0], -normal[:, 2], normal[:, 1]], -1).tolist())
    mesh.materials.append(bpy.data.materials.get(name) or worn(name))
    return mesh


def worn(name):
    """The pictures of a figure as a material, with the cloth that shows the player's color in crimson."""
    m = fabric.Mix(name)
    def picture(kind, color):
        made = m.tree.nodes.new("ShaderNodeTexImage")
        made.image = bpy.data.images.load(str(FIGURES / f"{name}.{kind}.webp"))
        made.image.colorspace_settings.name = "sRGB" if color else "Non-Color"
        return made.outputs[0]
    parts = m.tree.nodes.new("ShaderNodeSeparateColor")
    m.tree.links.new(picture("surface", False), parts.inputs[0])
    return m.done(picture("color", True), parts.outputs[0], parts.outputs[1])


def soldier(mesh, x, y, turn=0.0):
    made = bpy.data.objects.new(mesh.name, mesh)
    made.matrix_world = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    bpy.context.scene.collection.objects.link(made)
    return made


# ── Scenes: what is in the picture, and from where it is seen ──

# The soldiers look past the viewer, so that their shields are seen from the front.
ASIDE = -28
FROM_ABOVE = dict(turn=-6, pitch=46)


def attack_move(w):
    arrow([(0, 0.14, -0.6), (0, 0.14, 0.1)], 0.34, (0.8, 0.52), gilt())
    put(saif(w), (-0.42, -0.1, -0.44), (0, 43, 0), 1.3)
    return dict(turn=-16, pitch=10)


def patrol(w):
    soldier(figure("swordsman", "walk", 0.1), 0, 0.05, -38)
    metal = gilt()
    for begin in (22, 202):
        arrow(arc((0, 0, 0.06), 0.92, begin, begin + 112, up=(0, 1, 0)), 0.38, (0.9, 0.6), metal, 0.08, 0.1, (0, 0, 1))
    return dict(turn=0, pitch=40)


def guard(w):
    tower(w)
    put(gear.shield("kite", fabric.painted("kite", roster.CRIMSON, roster.GOLD, 0.42, (0, 0.05, 0.3)), w.pale, w.brass, w.steel, 0.42), (0.36, -0.75, 0.56), (0, 0, 8), 1.25)
    return dict(turn=-24, pitch=16)


def hold(w):
    put(gear.shield("tower", fabric.painted("tower", roster.CRIMSON, roster.GOLD, 0.42, (0, 0, 0.3)), w.pale, w.brass, w.steel, 0.42), (0, -0.16, 0.62), scale=1.12)
    for s in (-1, 1):
        shaft = finish(gear.sweep("shaft", [(0, 0, -0.66), (0, 0, 0.5)], [0.03, 0.03], 14), w.pale, 0)
        socket = finish(gear.sweep("socket", [(0, 0, 0.4), (0, 0, 0.47), (0, 0, 0.58)], [0.042, 0.042, 0.026], 14), w.brass, 0)
        point = gear.blade("point", 0.36, 0.15, 0.022, 0, w.blade, start=0.5, point=0.74, fuller=False)
        put(put([shaft, socket, point], turn=(0, 0, 90)), (0, 0.06 + 0.05 * s, 0.62), (0, s * 38, 0))
    return dict(turn=-12, pitch=8)


def stop(w):
    gauntlet(w)
    return dict(turn=-10, pitch=0)


def retreat(w):
    soldier(figure("archer", "run", 0.35), 0.0, -0.25, -66)
    arrow([(0.96, 0.1, 0.1), (0.96, 0.1, 1.15), *arc((0, 0.1, 1.15), 0.96, 4, 180), (-0.96, 0.1, 1.05)], 0.4, (0.96, 0.7), gilt(), 0.09, 0.12)
    return dict(turn=-10, pitch=12)


def power_rally(w):
    horn(w)
    return dict(turn=-14, pitch=10)


def power_charge(w):
    soldier(figure("ruler", "charge", 0.3), 0, 0, -62)
    return dict(turn=-4, pitch=12)


def power_stand(w):
    """A wall of three shields with their points in the ground, spears over it."""
    for k, (x, y) in enumerate(((-0.42, 0.1), (0.42, 0.1), (0, -0.06))):
        put(gear.shield("kite", fabric.painted(f"kite{k}", roster.CRIMSON, roster.GOLD, 0.42, (0, 0.05, 0.3)), w.pale, w.brass, w.steel, 0.42), (x, y, 0.62), (0, 0, 10 * (x > 0) - 10 * (x < 0)), 1.12)
    for x, lean in ((-0.5, -16), (0.5, 16), (-0.2, -5), (0.2, 5)):
        shaft = finish(gear.sweep("shaft", [(0, 0, -0.3), (0, 0, 0.95)], [0.03, 0.03], 14), w.pale, 0)
        point = gear.blade("point", 0.34, 0.15, 0.022, 0, w.blade, start=0.5, point=0.74, fuller=False)
        put(put([shaft, *put([point], (0, 0, 0.45))], turn=(0, 0, 90)), (x, 0.24, 0.5), (0, lean, 0))
    return dict(turn=-10, pitch=10)


def line(w):
    for k in range(4):
        for row in range(2):
            soldier(figure("spearman", "idle", 0.1 * k + 0.3 * row), (k - 1.5) * 0.92, row * 1.15, ASIDE)
    return dict(turn=-6, pitch=34)


def column(w):
    for k in range(2):
        for row in range(3):
            soldier(figure("swordsman", "walk", 0.1 + 0.03 * k), (k - 0.5) * 0.95, row * 1.2, ASIDE)
    return FROM_ABOVE


def square(w):
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            soldier(figure("swordsman", "idle", 0.1 * (x + y) + 0.3), x * 1.0, y * 1.25, ASIDE)
    return FROM_ABOVE


def wedge(w):
    for row in range(3):
        for k in range(row + 1):
            soldier(figure("royal_guard", "walk", 0.1), (k - row / 2) * 1.2, row * 1.15, ASIDE)
    return FROM_ABOVE


def shield_wall(w):
    for k in range(4):
        soldier(figure("shieldman", "idle", 0.2 * k), (k - 1.5) * 0.56, 0, -52)
    return dict(turn=-4, pitch=14)


def loose(w):
    for k, (x, y) in enumerate([(-1.15, 0.2), (0.45, -0.35), (1.35, 1.35), (-0.3, 1.75), (-1.4, 2.9), (0.75, 3.1)]):
        soldier(figure("archer", "idle", 0.15 * k), x, y, 12 + 9 * (k % 3 - 1))
    return FROM_ABOVE


def defensive(w):
    for k in range(7):
        a = 2 * math.pi * k / 7
        soldier(figure("shieldman", "idle", 0.13 * k), math.sin(a) * 1.3, -math.cos(a) * 1.3, math.degrees(a) - 50)
    soldier(figure("commander"), 0, 0, ASIDE)
    return FROM_ABOVE


def open_gate(w):
    gateway(w, True)
    return dict(turn=-14, pitch=10)


def close_gate(w):
    gateway(w, False)
    return dict(turn=-14, pitch=10)


def pour_oil(w):
    cauldron(w)
    return dict(turn=-8, pitch=14)


def pause_work(w):
    metal = gilt(0.05)
    for x in (-0.3, 0.3):
        put([slab("bar", [(-0.17, -0.6), (-0.17, 0.6), (0.17, 0.6), (0.17, -0.6)], 0.22, metal, 0.05)], (x, 0.2, 0))
    put(hammer(w), (0.06, -0.14, -0.06), (0, 42, 0), 1.12)
    return dict(turn=-16, pitch=10)


def resume_work(w):
    put([slab("wedge", [(-0.5, -0.64), (-0.5, 0.64), (0.62, 0)], 0.24, gilt(0.05), 0.06)], (0, 0.2, 0))
    put(hammer(w), (-0.06, -0.14, -0.08), (0, 42, 0), 1.12)
    return dict(turn=-16, pitch=10)


def rally(w):
    standard(w)
    return dict(turn=-14, pitch=16)


def torches(w):
    view = dict(turn=-14, pitch=12)
    torch(w, (view["turn"], view["pitch"]))
    return view


def upgrade(w):
    tower(w)
    arrow([(0.34, -0.62, 0.02), (0.34, -0.62, 0.5)], 0.27, (0.62, 0.44), gilt())
    return dict(turn=-24, pitch=16)


def repair(w):
    masonry([4, 3, 4, 2])
    put(trowel(w), (-0.02, -0.32, 0.36), (0, -40, 0), 1.3)
    put(hammer(w), (0.06, -0.5, 0.4), (0, 40, 0), 1.15)
    return dict(turn=-16, pitch=14)


def demolish(w):
    masonry([3, 2, 2, 1, 1])
    rubble([(0.56, -0.16, 1.1), (0.3, -0.44, 0.95), (0.68, -0.52, 0.85), (-0.06, -0.5, 0.7)])
    put(pickaxe(w), (0.3, -0.34, 1.02), (0, 30, 0), 1.12)
    return dict(turn=-16, pitch=14)


def trade(w):
    purse(w)
    return dict(turn=-8, pitch=24)


def diplomacy(w):
    put(scroll(w), turn=(0, 9, 0))
    return dict(turn=-16, pitch=8)


def research(w):
    book(w)
    return dict(turn=-16, pitch=48)


def military(w):
    put(gear.shield("round", fabric.painted("round", roster.CRIMSON, roster.GOLD, 0.42, ring=(0.8, 0.97)), w.pale, w.brass, w.steel, 0.42), (0, 0, 0.1))
    for s in (-1, 1):
        put(saif(w), (s * -0.5, 0.09 + 0.03 * s, -0.44), (0, 43, 0 if s > 0 else 180), 1.5)
    return dict(turn=-10, pitch=8)


SCENES = {"attackMove": attack_move, "patrol": patrol, "guard": guard, "hold": hold, "stop": stop, "retreat": retreat, "powerRally": power_rally, "powerCharge": power_charge, "powerStand": power_stand,
          "line": line, "column": column, "square": square, "wedge": wedge, "shieldWall": shield_wall, "loose": loose, "defensive": defensive,
          "openGate": open_gate, "closeGate": close_gate, "pourOil": pour_oil, "pauseWork": pause_work, "resumeWork": resume_work, "rally": rally,
          "upgrade": upgrade, "repair": repair, "demolish": demolish, "trade": trade, "diplomacy": diplomacy, "research": research, "military": military, "torches": torches}


def light(middle, reach):
    """Broad lamps, which metal mirrors, around something `reach` metres in size. There is no floor: the button is one."""
    scene = bpy.context.scene
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    back = world.node_tree.nodes["Background"]
    back.inputs[0].default_value, back.inputs[1].default_value = (0.5, 0.47, 0.44, 1), 0.7
    for where, energy, color, width in (((-3, -4, 5), 420, (1, 0.9, 0.76), 2.5), ((4, 2.5, 3.5), 520, (1, 0.84, 0.66), 2), ((-4.5, 2.5, 1.5), 260, (0.8, 0.88, 1), 2), ((3, -5, 0.5), 120, (0.85, 0.92, 1), 4)):
        lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "AREA"))
        lamp.data.energy, lamp.data.color, lamp.data.size = energy * reach ** 2 / 4, color, width * reach / 2
        lamp.location = Vector(middle) + Vector(where) * reach / 2
        lamp.rotation_euler = (-Vector(where)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lamp)


def picture(path, size, samples, turn, pitch, margin=0.03, exposure=0.35):
    """Draws what is there, as large as it fits, on nothing."""
    scene = bpy.context.scene
    shown = np.vstack([[tuple(ob.matrix_world @ v.co) for v in ob.data.vertices] for ob in look.shown()])
    t, p = math.radians(turn), math.radians(pitch)
    back = np.array([math.sin(t) * math.cos(p), -math.cos(t) * math.cos(p), math.sin(p)])
    right = np.array([math.cos(t), math.sin(t), 0])
    up = np.cross(back, right)
    flat = shown @ np.stack([right, up], 1)
    low, high = flat.min(0), flat.max(0)
    reach = (high - low).max()
    middle = (low + high) / 2
    light((shown.min(0) + shown.max(0)) / 2, reach)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type, camera.data.ortho_scale = "ORTHO", reach * (1 + 2 * margin)
    camera.data.clip_end = 100
    camera.location = Vector(right * middle[0] + up * middle[1] + back * (30 + (shown @ back).max()))
    camera.rotation_euler = Matrix(np.stack([right, up, back], 1).tolist()).to_euler()
    scene.view_settings.exposure = exposure
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = samples, True
    scene.render.resolution_x = scene.render.resolution_y = size * 2
    scene.render.film_transparent = True
    scene.view_settings.view_transform, scene.view_settings.look = "AgX", "AgX - Medium High Contrast"
    large = path.with_suffix(".png")
    scene.render.filepath = str(large)
    bpy.ops.render.render(write_still=True)
    Image.open(large).convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA").save(path, quality=88, method=6)
    large.unlink()


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*", default=list(SCENES))
    options.add_argument("--samples", type=int, default=96)
    options.add_argument("--size", type=int, default=192)
    args = options.parse_args()
    for name in args.names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        view = SCENES[name](roster.Wardrobe())
        picture(args.out / f"{name}.webp", args.size, args.samples, **view)
        print("##", name, flush=True)
