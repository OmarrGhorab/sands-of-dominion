"""Things on the pictures of `orders.py`: stouter than real ones, so that they stay what they are when they are small."""
import math
from pathlib import Path

import bpy
import bmesh  # Comes with bpy.
import numpy as np
from mathutils import Matrix, Vector

import fabric
import gear
from cloth import Frame, finish, gloves
from headgear import ball, mesh_object
from people import apply_all_but_armature, coordinates, service, set_coordinates


def gilt(beaten=0.16):
    """Gilt bronze, rubbed by many hands: brighter than the brass on weapons, and without its stains."""
    m = fabric.Mix("gilt")
    dull = m.ramp(m.noise(5, 4), 0.3, 0.8)
    dents = m.node("ShaderNodeTexVoronoi", Vector=m.place(), Scale=16.0)
    dents.feature = "SMOOTH_F1"
    return m.done(m.blend(dull, (1.0, 0.62, 0.17), (0.86, 0.45, 0.09)), m.math("ADD", 0.2, m.math("MULTIPLY", dull, 0.16)), 1.0, m.bump(dents.outputs[0], beaten, 0.02))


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


def courses(ob):
    """Lays the courses of `stone` around something, level with those of its neighbours."""
    layer = ob.data.uv_layers.new(name="blocks")
    for p in ob.data.polygons:
        for k in p.loop_indices:
            co = ob.data.vertices[ob.data.loops[k].vertex_index].co
            layer.data[k].uv = (co.y if abs(p.normal.x) > 0.5 else co.x, co.y if abs(p.normal.z) > 0.5 else co.z)
    return ob


def block(name, size, at, material, bevel=0.014):
    """A box with worn edges; `at` is the middle of its underside."""
    x, y, z = (s / 2 for s in size)
    ob = mesh_object(name, [(i * x, j * y, k * z + z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    ob.data.transform(Matrix.Translation(at))
    courses(ob)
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


def turned(name, profile, material, flat=1.0, sides=56):
    """Something from a lathe: (radius, height) from the bottom up."""
    verts = [(math.sin(a) * r, -math.cos(a) * r * flat, z) for r, z in profile for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    faces = [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for i in range(len(profile) - 1) for j in range(sides)]
    return finish(mesh_object(name, verts, faces), material, 0)


def hoop(radius, thick, material):
    """A ring without a seam, lying flat around the origin."""
    return turned("hoop", [(radius + math.cos(a) * thick, math.sin(a) * thick) for a in np.linspace(0, 2 * math.pi, 17)], material, sides=96)


def slab(name, outline, deep, material, bevel=0.02):
    """A plate cut along an outline of (x, z), its face to the viewer."""
    n = len(outline)
    verts = [(x, y, z) for y in (-deep / 2, deep / 2) for x, z in outline]
    ob = mesh_object(name, verts, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)])
    edge = ob.modifiers.new("edge", "BEVEL")
    edge.width, edge.segments, edge.limit_method = bevel, 3, "ANGLE"
    return finish(ob, material, 0, smooth=False)


def hammer(w):
    shaft = finish(gear.sweep("haft", [(0, 0, -0.62), (0, 0, -0.1), (0, 0, 0.5)], [0.042, 0.034, 0.032], 14), w.pale, 0)
    return [shaft, block("head", (0.46, 0.2, 0.2), (0, 0, 0.3), w.steel, 0.03), block("collar", (0.13, 0.23, 0.23), (0, 0, 0.285), w.brass, 0.015)]


def trowel(w):
    """A mason's trowel, its blade up and its back to the viewer."""
    return [slab("blade", [(0, 0.62), (-0.15, 0.24), (-0.1, 0.1), (0.1, 0.1), (0.15, 0.24)], 0.02, w.blade, 0.008),
            finish(gear.sweep("neck", [(0, 0.02, 0.18), (0, 0.06, 0.08), (0, 0.02, -0.02)], [0.018, 0.018, 0.02], 10), w.steel, 0),
            finish(gear.sweep("grip", [(0, 0.02, 0.0), (0, 0.02, -0.16), (0, 0.02, -0.34), (0, 0.02, -0.38)], [0.034, 0.046, 0.044, 0.02], 16), w.wood, 0)]


def pickaxe(w):
    arms = [(-0.52, -0.16), (-0.3, -0.03), (0, 0.03), (0.3, -0.03), (0.52, -0.16)]
    return [finish(gear.sweep("haft", [(0, 0, -0.95), (0, 0, 0.14)], [0.042, 0.038], 14), w.pale, 0),
            finish(gear.sweep("arms", [(x, 0, z) for x, z in arms], [0.008, 0.045, 0.06, 0.045, 0.008], 4), w.steel, 0, smooth=False),
            block("eye", (0.15, 0.15, 0.15), (0, 0, -0.045), w.steel, 0.02)]


def masonry(rows, seed=3):
    """Single blocks laid in courses; `rows` says how many lie in each, from the ground up, counted from the left."""
    rng, wall = np.random.default_rng(seed), ashlar()
    parts = []
    for k, count in enumerate(rows):
        for i in range(count):
            at = (i * 0.34 + (0.17 if k % 2 else 0) - 0.6, rng.uniform(-0.012, 0.012), k * 0.2)
            parts.append(block("ashlar", (0.332, 0.34, 0.194), at, wall, 0.022))
    return parts


def ashlar():
    """Sandstone that was cut into blocks, without joints."""
    m = fabric.Mix("ashlar")
    tone = m.blend(m.ramp(m.noise(3, 5), 0.35, 0.7), (0.56, 0.36, 0.17), (0.36, 0.215, 0.1))
    return m.done(tone, 0.9, 0.0, m.bump(m.noise(14, 8, rough=0.7), 0.9, 0.03))


def rubble(places, seed=5):
    """Blocks as they fell."""
    rng, wall = np.random.default_rng(seed), ashlar()
    return [part for x, y, size in places for part in put([block("fallen", (0.3 * size, 0.26 * size, 0.19 * size), (0, 0, -0.095 * size), wall, 0.03)], (x, y, 0.1 * size), tuple(rng.uniform(-28, 28, 3)))]


def gateway(w, open_):
    """Two turrets and a pointed arch, its doors shut or thrown open onto the light."""
    wall = stone()
    half, spring, top = 0.33, 0.5, 0.92
    lancet = [(half * (1 - t ** 1.9), spring + (top - spring) * math.sin(t * math.pi / 2)) for t in np.linspace(0, 1, 12)]
    curve = [(half, 0), *lancet, *[(-x, z) for x, z in lancet[-2::-1]], (-half, 0)]
    front = [(-0.46, 0), (-0.46, 1.16), (0.46, 1.16), (0.46, 0)]
    # Seen from the front it is one plate around the opening.
    parts = [courses(slab("wall", [*curve, *front], 0.4, wall, 0.008))]
    parts += [block("turret", (0.34, 0.56, 1.34), (s * 0.6, 0, 0), wall) for s in (-1, 1)] + [block("cornice", (0.42, 0.64, 0.12), (s * 0.6, 0, 1.3), wall) for s in (-1, 1)]
    parts += [block("merlon", (0.13, 0.16, 0.17), (s * 0.6 + x * 0.13, y * 0.22, 1.42), wall, 0.015) for s in (-1, 1) for x in (-1, 1) for y in (-1, 1)]
    parts += [block("merlon", (0.16, 0.4, 0.15), (x * 0.3, 0, 1.15), wall, 0.015) for x in (-1, 0, 1)]
    parts.append(finish(gear.sweep("arch", [(x, -0.2, z) for x, z in curve], [0.035] * len(curve), 8), ashlar(), 0))
    leaf = [(0, 0), (0, top), *[(-x, z) for x, z in lancet[-2::-1]], (-half, 0)]
    for s in (-1, 1):
        door = [slab("door", [(s * -x, z) for x, z in leaf][::s], 0.05, w.wood, 0.006)]
        door += [finish(gear.sweep("strap", [(s * 0.03, -0.034, z), (s * (half - 0.02), -0.034, z)], [0.022, 0.022], 6), w.blue_steel, 0) for z in (0.14, 0.44)]
        door += [ball((s * x, -0.05, z), 0.016, w.brass, 8) for x in (0.08, 0.17, 0.26) for z in (0.14, 0.44)]
        if open_:
            # Hinged at the jambs, and turned towards the viewer.
            put(put(door, (-s * half, 0, 0)), (s * (half + 0.01), -0.22, 0), (0, 0, s * 112))
        else:
            put(door, (0, -0.1, 0))
        parts += door
    if open_:
        parts.append(finish(mesh_object("light", [(-half, 0.15, 0), (half, 0.15, 0), (half, 0.15, top), (-half, 0.15, top)], [(0, 1, 2, 3)]), fabric.glow("daylight", (1.0, 0.5, 0.14), 0.85), 0))
    return parts


def earth():
    """Dug soil, in clods."""
    m = fabric.Mix("earth")
    grain = m.noise(9, 7, rough=0.75)
    return m.done(m.blend(m.ramp(grain, 0.35, 0.65), (0.13, 0.068, 0.03), (0.34, 0.2, 0.095)), 0.97, 0.0, m.bump(grain, 1.0, 0.06))


def heap(places, seed=8):
    """Soil as it was thrown out: (x, y, radius, height) of each heap."""
    rng, soil, parts = np.random.default_rng(seed), earth(), []
    for x, y, radius, height in places:
        lump = turned("heap", [(radius * math.cos(a) ** 0.8, height * math.sin(a)) for a in np.linspace(0, math.pi / 2 - 0.02, 14)], soil)
        co = coordinates(lump.data)
        ways = rng.normal(0, 1, (9, 3))
        co[:, :2] *= 1 + 0.07 * sum(np.sin(co @ (way * 9 / radius) + k) for k, way in enumerate(ways))[:, None] / 3
        set_coordinates(lump.data, co)
        parts += put([lump], (x, y, 0))
    return parts


def adit(w):
    """The mouth of a tunnel: two frames of timber, one behind the other, and the dark between them."""
    parts = [block("dark", (0.8, 0.04, 0.84), (0, 0.19, 0), fabric.plain("dark", (0.004, 0.003, 0.002), 1.0), 0.002)]
    for y, size in ((0, 1.0), (0.3, 0.93)):
        parts += [part for s in (-1, 1) for part in put([block("post", (0.15 * size, 0.15, 0.88 * size), (0, 0, 0), w.wood, 0.02)], (s * 0.44, y, 0), (0, s * -4, 0))]
        parts.append(block("lintel", (1.24 * size, 0.18, 0.16), (0, y, 0.86 * size), w.wood, 0.02))
    return parts


def torch(w):
    """A stick wound with tow, and the flame on it, hottest at its root."""
    fire = fabric.Mix("flame")
    parts_of = fire.node("ShaderNodeSeparateXYZ", Vector=fire.place())
    height = fire.ramp(fire.math("ADD", parts_of.outputs[2], fire.math("MULTIPLY", fire.noise(6, 4), 0.3)), 0.2, 1.0)
    fire.tree.links.new(fire.blend(height, (1.0, 0.3, 0.008), (0.75, 0.018, 0.0)), fire.shader.inputs["Emission Color"])
    fire.shader.inputs["Emission Strength"].default_value = 0.5
    burning = fire.done((0.05, 0.01, 0.0), 0.6)
    parts = [finish(gear.sweep("haft", [(0, 0, -0.72), (0, 0, 0.08)], [0.062, 0.075], 14), w.wood, 0),
             finish(gear.sweep("tow", [(0, 0, -0.08), (0, 0, 0.02), (0, 0, 0.16), (0, 0, 0.24)], [0.09, 0.15, 0.15, 0.08], 18), fabric.smoulder("tow"), 0)]
    # One tall tongue and two small ones beside it, each leaning with the air.
    for x, y, tall, wide, lean in ((0, 0, 0.92, 0.2, 0.12), (-0.2, -0.06, 0.6, 0.085, -0.16), (0.21, -0.06, 0.46, 0.075, 0.2)):
        t = np.linspace(0, 1, 26)
        path = np.c_[x + lean * np.sin(t * 4.2) * t, np.full(26, y), 0.02 + tall * t]
        parts.append(finish(gear.sweep("tongue", path, wide * np.sin(np.pi * np.clip(t, 0.05, 1) ** 0.55) ** 0.9 + 0.004, 18), burning, 0))
    return parts


def cauldron(w):
    """An iron pot, tipped, with burning oil running over its lip."""
    iron = fabric.steel("iron", (0.17, 0.17, 0.18), 0.42, 0.25, 0.5)
    outside = [(0.02, -0.42), (0.2, -0.4), (0.36, -0.28), (0.44, -0.08), (0.43, 0.12), (0.37, 0.26), (0.42, 0.32), (0.4, 0.35), (0.34, 0.3), (0.38, 0.12), (0.39, -0.05), (0.2, -0.2)]
    fire = fabric.Mix("oil")
    heat = fire.ramp(fire.noise(7, 4), 0.35, 0.65)
    fire.tree.links.new(fire.blend(heat, (0.9, 0.06, 0.0), (1.0, 0.36, 0.015)), fire.shader.inputs["Emission Color"])
    fire.shader.inputs["Emission Strength"].default_value = 0.8
    burning = fire.done((0.06, 0.01, 0.0), 0.2)
    pot = [turned("pot", outside, iron), turned("surface", [(0.0, 0.2), (0.375, 0.2)], burning)]
    pot += [finish(gear.sweep("band", [(math.sin(a) * 0.447, -math.cos(a) * 0.447, 0.02) for a in np.linspace(0, 2 * math.pi, 57)], [0.022] * 57, 8), w.brass, 0)]
    for s in (-1, 1):
        pot.append(finish(gear.sweep("ring", [(math.cos(a) * 0.1, s * 0.49, 0.06 + math.sin(a) * 0.1) for a in np.linspace(0, 2 * math.pi, 25)], [0.02] * 25, 8), w.steel, 0))
    put(pot, (0.16, 0, 0.34), (0, -58, 0))
    fall = [(0.06, 0, 0.52), (-0.1, 0, 0.5), (-0.23, 0, 0.42), (-0.3, 0, 0.26), (-0.325, 0, 0.0), (-0.33, 0, -0.3), (-0.33, 0, -0.52)]
    path = np.array([np.interp(np.linspace(0, 1, 40), np.linspace(0, 1, 7), [p[k] for p in fall]) for k in range(3)]).T
    stream = finish(gear.sweep("stream", path, [0.15 - 0.07 * min(1, t * 2) + 0.016 * math.sin(t * 19) + 0.05 * max(0, t - 0.8) * 5 for t in np.linspace(0, 1, 40)], 16, 1.0), burning, 0)
    pool = turned("pool", [(0.0, -0.49), (0.3, -0.5), (0.36, -0.53), (0.3, -0.56), (0, -0.56)], burning, 0.7)
    return [*pot, stream, *put([pool], (-0.3, 0, 0))]


def torch(w, toward):
    """Pitch and rags in an iron basket, alight. `toward` is the (turn, pitch) from which it is seen: the flame is a moment
    of the game's own moving sheet, drawn on a pane that faces the viewer."""
    iron = fabric.steel("iron", (0.2, 0.2, 0.21), 0.4, 0.25, 0.4)
    coal = fabric.Mix("coal")
    heat = coal.ramp(coal.noise(9, 4), 0.4, 0.62)
    coal.tree.links.new(coal.blend(heat, (0.25, 0.01, 0.0), (1.0, 0.3, 0.02)), coal.shader.inputs["Emission Color"])
    coal.shader.inputs["Emission Strength"].default_value = 0.9
    parts = [finish(gear.sweep("haft", [(0, 0, -0.72), (0, 0, -0.3), (0, 0, 0.1)], [0.082, 0.076, 0.088], 18), w.pale, 0), turned("rags", [(0.0, 0.05), (0.12, 0.07), (0.17, 0.18), (0.16, 0.32), (0.08, 0.4), (0, 0.42)], coal.done((0.03, 0.02, 0.015), 0.8))]
    for z, r in ((0.05, 0.09), (0.3, 0.215)):
        parts.append(finish(gear.sweep("band", [(math.sin(a) * r, -math.cos(a) * r, z) for a in np.linspace(0, 2 * math.pi, 41)], [0.026] * 41, 10), iron, 0))
    for a in np.linspace(0, 2 * math.pi, 7)[:-1]:
        parts.append(finish(gear.sweep("rib", [(math.sin(a) * r, -math.cos(a) * r, z) for r, z in ((0.08, 0.0), (0.15, 0.1), (0.21, 0.28), (0.25, 0.44))], [0.026, 0.026, 0.024, 0.014], 10), iron, 0))
    parts += [finish(gear.sweep("wrap", [(math.sin(a) * 0.084, -math.cos(a) * 0.084, -0.5 + a * 0.008) for a in np.linspace(0, 12 * math.pi, 160)], [0.016] * 160, 8), w.cord, 0)]
    put(parts, turn=(0, -38, 0), scale=1.1)
    top = parts[1].data.vertices
    at = sum((v.co for v in top), Vector()) / len(top)
    m = fabric.Mix("flame")
    sheet = m.node("ShaderNodeTexImage", Vector=m.node("ShaderNodeTexCoord").outputs["UV"])
    sheet.image = bpy.data.images.load(str(Path(__file__).parents[2] / "client/public/sprites/flame.webp"))
    tree, glow, clear, both = m.tree, m.node("ShaderNodeEmission"), m.node("ShaderNodeBsdfTransparent"), m.node("ShaderNodeMixShader")
    glow.inputs["Strength"].default_value = 1.05
    # Film bleaches so bright a light, so it starts out redder than it is.
    deep = m.node("ShaderNodeVectorMath")
    deep.operation, deep.inputs[1].default_value = "MULTIPLY", (1.0, 0.72, 0.02)
    m.tree.links.new(sheet.outputs["Color"], deep.inputs[0])
    for a, b in ((deep.outputs[0], glow.inputs["Color"]), (sheet.outputs["Alpha"], both.inputs[0]), (clear.outputs[0], both.inputs[1]), (glow.outputs[0], both.inputs[2])):
        tree.links.new(a, b)
    lit = m.done((0, 0, 0), 1.0)
    tree.links.new(both.outputs[0], next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    t, p = (math.radians(x) for x in toward)
    right, up = Vector((math.cos(t), math.sin(t), 0)), Vector((-math.sin(t) * math.sin(p), math.cos(t) * math.sin(p), math.cos(p)))
    near = right.cross(up)
    pane = finish(mesh_object("flame", [tuple(at + near * 0.02 + right * x + up * z) for x, z in ((-0.56, -0.16), (0.56, -0.16), (0.56, 1.3), (-0.56, 1.3))], [(0, 1, 2, 3)]), lit, 0, smooth=False)
    # A moment in which it is full and leans the way the torch leans, without the empty air around it.
    column, row = 2, 2
    for loop, (u, v) in zip(pane.data.uv_layers.new(name="UVMap").data, ((0.08, 0.05), (0.92, 0.05), (0.92, 0.75), (0.08, 0.75))):
        loop.uv = ((column + u) / 8, 1 - (row + 1 - v) / 4)
    return [*parts, pane]


def standard(w):
    """The flag that recruits gather at, in a ring on the ground."""
    parts = put(gear.banner(w.wood, w.flag, w.brass, 1.62, 0.5, (1.02, 1.0)), (0, -0.1, 0.5))
    parts.append(finish(gear.sweep("staff", [(0, 0.06, 0), (0, 0.02, 1.62)], [0.042, 0.034], 12), w.pale, 0))
    star = [(math.sin(k * math.pi / 8) * r, math.cos(k * math.pi / 8) * r) for k, r in enumerate([0.24, 0.165] * 8)]
    parts += put([slab("star", star, 0.03, gilt(0.05), 0.008)], (0, -0.2, 1.12), (-4, 0, 0))
    parts.append(finish(gear.sweep("ring", [(math.sin(a) * 0.5, -math.cos(a) * 0.5, 0.03) for a in np.linspace(0, 2 * math.pi, 65)], [0.06] * 65, 10), gilt(), 0))
    return parts


def coins(metal, x, y, count, r=0.17):
    """A pile of coins, each a little off the one below."""
    rng, parts = np.random.default_rng(int(abs(x * 100)) + count), []
    for k in range(count):
        dx, dy = rng.uniform(-0.014, 0.014, 2)
        parts += put([turned("coin", [(0, 0), (r * 0.95, 0), (r, 0.008), (r, 0.042), (r * 0.95, 0.05), (r * 0.86, 0.05), (r * 0.82, 0.042), (0, 0.042)], metal, 1.0, 40)], (x + dx, y + dy, k * 0.052))
    return parts


def purse(w):
    """A full sack, tied at its neck, and money before it."""
    sack = [turned("sack", [(0, 0), (0.28, 0.0), (0.4, 0.09), (0.44, 0.24), (0.38, 0.42), (0.24, 0.58), (0.13, 0.66), (0.12, 0.7), (0.2, 0.78), (0.25, 0.86), (0.22, 0.85), (0.1, 0.72)], fabric.leather("sack", (0.27, 0.15, 0.065), 0.3, 0.0), 0.9),
            finish(gear.sweep("tie", [(math.sin(a) * 0.135, -math.cos(a) * 0.125, 0.68) for a in np.linspace(0, 2 * math.pi, 33)], [0.028] * 33, 8), w.team_cord, 0)]
    for v in sack[0].data.vertices:
        # Cloth gathers in folds towards the tie.
        a, pull = math.atan2(v.co.x, -v.co.y), math.exp(-((v.co.z - 0.7) / 0.2) ** 2)
        v.co.xy *= 1 + 0.13 * pull * math.cos(a * 9) + 0.02 * math.sin(a * 3 + v.co.z * 8)
    metal = gilt()
    return [*put(sack, (-0.14, 0.1, 0)), *coins(metal, 0.36, -0.22, 7), *coins(metal, 0.06, -0.44, 4), *coins(metal, 0.45, 0.12, 3)]


def parchment(name="parchment"):
    m = fabric.Mix(name)
    return m.done(m.blend(m.ramp(m.noise(4, 6), 0.35, 0.75), (0.72, 0.55, 0.31), (0.5, 0.33, 0.15)), 0.8, 0.0, m.bump(m.noise(24, 5), 0.2, 0.01))


def scroll(w):
    """A treaty, open between its rollers, with a seal of wax."""
    sheet, rows = parchment(), 30
    verts = [(x, 0.05 * math.cos(t * 2 * math.pi) - 0.02, (0.5 - t) * 1.16) for t in np.linspace(0, 1, rows) for x in (-0.4, 0.4)]
    parts = [finish(mesh_object("sheet", verts, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(rows - 1)]), sheet, 0.012)]
    for s in (-1, 1):
        parts.append(finish(gear.sweep("roll", [(-0.43, 0.02, s * 0.6), (0.43, 0.02, s * 0.6)], [0.085, 0.085], 24), sheet, 0))
        parts.append(finish(gear.sweep("roller", [(-0.54, 0.02, s * 0.6), (0.54, 0.02, s * 0.6)], [0.04, 0.04], 14), w.wood, 0))
        parts += [ball((k * 0.56, 0.02, s * 0.6), 0.062, w.brass, 16) for k in (-1, 1)]
    for k, long in enumerate((0.56, 0.6, 0.5, 0.58, 0.3)):
        z = 0.36 - k * 0.12
        y = 0.05 * math.cos((0.5 - z / 1.16) * 2 * math.pi) - 0.036
        parts.append(finish(gear.sweep("line", [(-0.3, y, z), (-0.3 + long, y, z)], [0.017, 0.017], 6), w.cord, 0))
    seal = fabric.plain("wax", (0.36, 0.012, 0.01), 0.3)
    parts += put([turned("seal", [(0, 0.05), (0.1, 0.05), (0.115, 0.06), (0.14, 0.055), (0.165, 0.03), (0.155, 0.0)], seal, 1.0, 40)], (0.16, 0.0, -0.3), (90, 0, 0))
    parts += [slab("ribbon", [(0.1 + x, -0.38), (0.17 + x, -0.38), (0.19 + x * 2.4, -0.74), (0.13 + x * 2.4, -0.69), (0.07 + x * 2.4, -0.74)], 0.012, w.team_cord, 0.002) for x in (-0.03, 0.05)]
    return parts


def book(w):
    """Lies open, written on both pages."""
    paper, parts = parchment("paper"), []
    for s in (-1, 1):
        rows = 18
        lift = lambda t: 0.03 + 0.15 * math.sin(min(1, t * 1.25) * math.pi) ** 0.8 * (1 - 0.45 * t) + 0.05 * (1 - t)
        ts = np.linspace(0, 1, rows)
        verts = [(s * t * 0.66, y, z) for t in ts for y, z in ((-0.44, lift(t)), (0.44, lift(t)), (0.44, 0.0), (-0.44, 0.0))]
        faces = [(i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j) for i in range(rows - 1) for j in range(4)] + [(0, 1, 2, 3), tuple(range(rows * 4 - 4, rows * 4))]
        parts.append(finish(mesh_object("pages", verts, faces), paper, 0, smooth=False))
        parts.append(block("cover", (0.74, 0.98, 0.035), (s * 0.37, 0, -0.036), fabric.leather("binding", (0.2, 0.022, 0.014), 0.5, 0.0), 0.012))
        for k in range(6):
            reach = np.linspace(0.17, 0.56 if k < 5 else 0.36, 8)
            parts.append(finish(gear.sweep("line", [(s * t, 0.32 - k * 0.125, lift(t / 0.66) + 0.004) for t in reach], [0.016] * 8, 6), w.cord, 0))
        parts += [ball((s * 0.71, y * 0.46, -0.01), 0.035, w.brass, 12) for y in (-1, 1)]
    parts.append(slab("marker", [(-0.035, 0.0), (0.035, 0.0), (0.035, 0.34), (0, 0.29), (-0.035, 0.34)], 0.012, w.team_cord, 0.002))
    put(parts[-1:], (0, -0.43, 0.06), (160, 0, 0))
    return parts
