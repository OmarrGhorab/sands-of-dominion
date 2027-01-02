"""The pictures on the buttons of orders and formations.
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
import bmesh  # Comes with bpy.
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import gear
import look
import roster
from cloth import Frame, finish, gloves
from headgear import ball, mesh_object
from people import apply_all_but_armature, coordinates, service, set_coordinates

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


# ── Things ──

def gilt():
    """Gilt bronze, rubbed by many hands: brighter than the brass on weapons, and without its stains."""
    m = fabric.Mix("gilt")
    dull = m.ramp(m.noise(5, 4), 0.3, 0.8)
    dents = m.node("ShaderNodeTexVoronoi", Vector=m.place(), Scale=16.0)
    dents.feature = "SMOOTH_F1"
    return m.done(m.blend(dull, (1.0, 0.62, 0.17), (0.86, 0.45, 0.09)), m.math("ADD", 0.2, m.math("MULTIPLY", dull, 0.16)), 1.0, m.bump(dents.outputs[0], 0.16, 0.02))


def arrow(path, wide, head, metal, deep=0.05, ridge=0.07, ahead=(0, -1, 0)):
    """A beaten arrow along a path, with a ridge down its middle that parts the light. `head` is (width, length);
    `ahead` is where its face looks."""
    path, ahead = [Vector(p) for p in path], Vector(ahead)
    count, verts, faces = len(path), [], []
    def section(at, way, half, lift):
        side = way.cross(ahead).normalized()
        verts.extend([at - side * half + ahead * deep, at + ahead * (deep + lift), at + side * half + ahead * deep, at + side * half - ahead * deep, at - side * half - ahead * deep])
    for i, at in enumerate(path):
        way = (path[min(i + 1, count - 1)] - path[max(i - 1, 0)]).normalized()
        section(at, way, wide / 2, ridge)
    way = (path[-1] - path[-2]).normalized()
    # The head: barbs a little behind the end of the shaft, and a point.
    section(path[-1] - way * head[1] * 0.12, way, head[0] / 2, ridge)
    tip = len(verts)
    verts.extend([path[-1] + way * head[1] + ahead * deep, path[-1] + way * head[1] - ahead * deep])
    for i in range(count - 1):
        a, b = i * 5, i * 5 + 5
        faces += [(a + j, b + j, b + (j + 1) % 5, a + (j + 1) % 5) for j in range(5)]
    faces.append((0, 1, 2, 3, 4))
    a, b = (count - 1) * 5, count * 5
    faces += [(a, b, a + 1), (a + 1, b + 2, a + 2), (a + 1, b, tip), (a + 1, tip, b + 2), (b, a, a + 4, b + 4), (a + 2, b + 2, b + 3, a + 3)]
    faces += [(b + 4, tip + 1, tip, b), (b + 2, tip, tip + 1, b + 3), (a + 4, a + 3, b + 3, tip + 1, b + 4)]
    ob = finish(mesh_object("arrow", [tuple(v) for v in verts], faces), metal, 0, smooth=False)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    worn_edge = ob.modifiers.new("edge", "BEVEL")
    worn_edge.width, worn_edge.segments, worn_edge.limit_method, worn_edge.angle_limit = min(deep, wide) * 0.22, 3, "ANGLE", math.radians(25)
    return ob


def arc(middle, radius, begin, end, across=(1, 0, 0), up=(0, 0, 1), steps=28):
    """Points on a circle; degrees run from `across` towards `up`."""
    return [Vector(middle) + (Vector(across) * math.cos(a) + Vector(up) * math.sin(a)) * radius for a in np.radians(np.linspace(begin, end, steps))]


def put(parts, at=(0, 0, 0), turn=(0, 0, 0), scale=1.0):
    """Turns are degrees around X, then Y, then Z."""
    place = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn[2]), 4, "Z") @ Matrix.Rotation(math.radians(turn[1]), 4, "Y") @ Matrix.Rotation(math.radians(turn[0]), 4, "X") @ Matrix.Scale(scale, 4)
    for part in parts:
        part.data.transform(place)
    return parts


def saif(w):
    """A curved sword, heavier than a real one so that it stays a sword when it is small. Its flat side faces -Y."""
    parts = [gear.blade("blade", 0.86, 0.125, 0.011, -0.2, w.blade, start=0.08, point=0.34, flare=0.3),
             finish(gear.sweep("grip", [(0, 0, 0.07), (0, 0.006, -0.02), (0, 0, -0.1)], [0.024, 0.027, 0.024], 14), w.dark, 0),
             finish(gear.sweep("guard", [(0, -0.15, 0.1), (0, -0.08, 0.082), (0, 0, 0.078), (0, 0.08, 0.082), (0, 0.15, 0.1)], [0.022, 0.016, 0.026, 0.016, 0.022], 12), w.brass, 0),
             finish(gear.sweep("pommel", [(0, 0, -0.09), (0, -0.012, -0.125), (0, -0.045, -0.15)], [0.028, 0.032, 0.022], 12), w.brass, 0),
             *(ball((0, s * 0.155, 0.103), 0.026, w.brass, 14) for s in (-1, 1)), ball((0.022, 0, 0.078), 0.02, w.ruby, 14), ball((-0.022, 0, 0.078), 0.02, w.ruby, 14)]
    return put(parts, turn=(0, 0, 90))


def stone():
    """Courses of sandstone blocks."""
    m = fabric.Mix("stone")
    uv = m.tree.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "blocks"
    wall = m.node("ShaderNodeTexBrick", Vector=uv.outputs[0], Color1=(0.56, 0.36, 0.17), Color2=(0.34, 0.2, 0.09), Mortar=(0.17, 0.1, 0.05), Scale=1.0)
    for key, value in (("Mortar Size", 0.018), ("Mortar Smooth", 0.3), ("Brick Width", 0.36), ("Row Height", 0.18)):
        wall.inputs[key].default_value = value
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(7, 6), 0.4, 0.75), 0.45), wall.outputs[0], (0.2, 0.12, 0.06))
    return m.done(tone, 0.9, 0.0, m.bump(wall.outputs[1], -0.7, 0.02, m.bump(m.noise(14, 8, rough=0.7), 0.9, 0.035)))


def block(name, size, at, material, bevel=0.014):
    """A box with worn edges; `at` is the middle of its underside."""
    x, y, z = (s / 2 for s in size)
    ob = mesh_object(name, [(i * x, j * y, k * z + z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    layer = ob.data.uv_layers.new(name="blocks")
    for p in ob.data.polygons:
        for k in p.loop_indices:
            co = ob.data.vertices[ob.data.loops[k].vertex_index].co + Vector(at)
            layer.data[k].uv = (co.y if abs(p.normal.x) > 0.5 else co.x, co.y if abs(p.normal.z) > 0.5 else co.z)
    ob.data.transform(Matrix.Translation(at))
    edge = ob.modifiers.new("edge", "BEVEL")
    edge.width, edge.segments = bevel, 2
    return finish(ob, material, 0, smooth=False)


def tower(w):
    """A squat tower: what it is must be plain from its battlements alone."""
    wall = stone()
    parts = [block("foot", (0.86, 0.86, 0.14), (0, 0, 0), wall), block("wall", (0.74, 0.74, 0.84), (0, 0, 0.12), wall), block("gallery", (0.94, 0.94, 0.16), (0, 0, 0.94), wall)]
    parts += [block("corbel", (0.1, 0.1, 0.12), (x * 0.3, y * 0.4, 0.83), wall) for x in (-1, 0, 1) for y in (-1, 1)] + [block("corbel", (0.1, 0.1, 0.12), (x * 0.4, y * 0.3, 0.83), wall) for x in (-1, 1) for y in (-1, 0, 1)]
    parts += [block("merlon", (0.22, 0.22, 0.24), (x * 0.36, y * 0.36, 1.09), wall, 0.02) for x in (-1, 0, 1) for y in (-1, 0, 1) if x or y]
    # Slits for archers: one in each wall that is seen.
    return parts + [block("slit", (0.06, 0.03, 0.28), (-0.14, -0.365, 0.42), w.cord, 0.002), block("slit", (0.03, 0.06, 0.28), (-0.365, 0, 0.42), w.cord, 0.002)]


def gauntlet(w):
    """The right glove of a soldier, palm to the viewer, the fingers up."""
    humans = service("HumanService")
    shape = service("TargetService").get_default_macro_info_dict()
    shape.update(gender=1.0, age=0.5, muscle=0.8, weight=0.55, height=0.55, race={"asian": 0, "african": 0.2, "caucasian": 0.8})
    body = humans.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, macro_detail_dict=shape)
    rig = humans.add_builtin_rig(body, "game_engine")
    apply_all_but_armature(body)
    frame = Frame(body, rig)
    wrist, middle = frame.bone("hand_r"), frame.bone("middle_01_r")
    way = (middle - wrist) / np.linalg.norm(middle - wrist)
    across = frame.bone("index_01_r") - frame.bone("pinky_01_r")
    across -= way * (across @ way)
    across /= np.linalg.norm(across)
    palm = np.cross(way, across)
    if palm @ (frame.bone("thumb_03_r") - middle) < 0:
        palm = -palm
    turn = np.stack([np.cross(-palm, way), -palm, way], 1)
    parts = gloves(frame, fabric.leather("glove", (0.2, 0.082, 0.03), 0.6, 0.0))
    for part in parts:
        part.modifiers.clear()
        set_coordinates(part.data, (coordinates(part.data) - wrist) @ turn)
        # The left glove hangs on the other side of the body.
        bm = bmesh.new()
        bm.from_mesh(part.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.length > 0.5], context="VERTS")
        bm.to_mesh(part.data)
        bm.free()
    for ob in (body, rig):
        bpy.data.objects.remove(ob)
    # A steel cuff, flared like a cup, with a rolled and gilt edge.
    cup = [(0.043, 0.0), (0.041, -0.03), (0.047, -0.07), (0.06, -0.115), (0.066, -0.13)]
    verts = [(math.sin(a) * r, -math.cos(a) * r * 0.82, z) for r, z in cup for a in np.linspace(0, 2 * math.pi, 48, endpoint=False)]
    parts.append(finish(mesh_object("cuff", verts, [(i * 48 + j, i * 48 + (j + 1) % 48, (i + 1) * 48 + (j + 1) % 48, (i + 1) * 48 + j) for i in range(len(cup) - 1) for j in range(48)]), w.steel, 0.003))
    for (r, z), thick in ((cup[0], 0.0042), (cup[-1], 0.0055), ((0.0445, -0.055), 0.003)):
        ring = [(math.sin(a) * (r + 0.002), -math.cos(a) * (r + 0.002) * 0.82, z) for a in np.linspace(0, 2 * math.pi, 49)]
        parts.append(finish(gear.sweep("edge", ring, [thick] * 49, 10), w.brass, 0))
    return parts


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


SCENES = {"attackMove": attack_move, "patrol": patrol, "guard": guard, "hold": hold, "stop": stop, "retreat": retreat,
          "line": line, "column": column, "square": square, "wedge": wedge, "shieldWall": shield_wall, "loose": loose, "defensive": defensive}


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


def picture(path, size, samples, turn, pitch, margin=0.03):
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
    scene.view_settings.exposure = 0.35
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
