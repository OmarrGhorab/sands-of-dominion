"""Weapons, shields and armor. Weapons are built upright with the grip at the origin and then put into a hand."""
import math

import bpy
import numpy as np
from mathutils import Matrix

from cloth import (CENTRE, attribute, bind, borrow, cut, dressed, finish, inflate, outside, piece, piping, relax,
                   rigid, smoothstep, trunk_only, under, weave, weigh)
from headgear import ball, mesh_object
from people import coordinates


def sweep(name, points, radii, sides=8, flat=1.0):
    """A tube through points; `radii` per point; `flat` squeezes it along X."""
    points = np.array(points, float)
    verts, faces = [], []
    for i, p in enumerate(points):
        way = points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]
        way /= np.linalg.norm(way)
        side = np.cross(way, [0, 1, 0] if abs(way[1]) < 0.9 else [1, 0, 0]); side /= np.linalg.norm(side)
        up = np.cross(way, side)
        for j in range(sides):
            a = 2 * math.pi * j / sides
            verts.append(p + side * math.cos(a) * radii[i] * flat + up * math.sin(a) * radii[i])
    for i in range(len(points) - 1):
        faces += [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for j in range(sides)]
    faces += [tuple(range(sides)), tuple(range((len(points) - 1) * sides, len(points) * sides))]
    return mesh_object(name, verts, faces)


def pole(name, low, high, radius, material, tip=None, bend=0.0):
    zs = np.linspace(low, high, 24)
    return finish(sweep(name, [(bend * math.sin(z * 3), 0, z) for z in zs], [radius + (tip - radius) * i / 23 if tip else radius for i in range(24)], 10), material, 0)


def blade(name, long, wide, thick, curve, material, start=0.07, point=0.2, fuller=True, flare=0.0):
    """A blade with edges, a ridge or groove, and its own curve. The edge faces -Y."""
    rows = 40
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        z = start + long * t
        y = curve * t * t * long
        w = wide * (1 + flare * math.exp(-((t - 0.72) / 0.13) ** 2)) * (1 - 0.25 * t) * (1 if t < 1 - point else max(0.0, 1 - max(0.0, (t - 1 + point) / point) ** 1.7) + 0.02)
        h = thick * (1 - 0.5 * t)
        groove = h * (0.45 if fuller and t < 0.7 else 1)
        section = [(0, -w / 2), (h * 0.9, -w * 0.16), (groove, 0), (h * 0.9, w * 0.16), (0, w / 2), (-h * 0.9, w * 0.16), (-groove, 0), (-h * 0.9, -w * 0.16)]
        verts += [(x, y + e, z) for x, e in section]
    for i in range(rows):
        faces += [(i * 8 + j, i * 8 + (j + 1) % 8, (i + 1) * 8 + (j + 1) % 8, (i + 1) * 8 + j) for j in range(8)]
    faces += [tuple(range(8)), tuple(range(rows * 8, rows * 8 + 8))]
    return finish(mesh_object(name, verts, faces), material, 0, smooth=False)


def sword(metal, grip, fitting, long=0.78, curve=0.0, wide=0.05, edge=None):
    made = [blade("blade", long, wide, 0.0045, curve, edge or metal, point=0.16 if not curve else 0.3)]
    made.append(pole("grip", -0.055, 0.06, 0.0135, grip))
    if curve:
        made.append(finish(sweep("guard", [(0, -0.075, 0.072), (0, -0.04, 0.064), (0, 0, 0.062), (0, 0.04, 0.064), (0, 0.075, 0.072)], [0.009, 0.006, 0.009, 0.006, 0.009], 8), fitting, 0))
        made.append(finish(sweep("pommel", [(0, 0, -0.055), (0, -0.012, -0.075), (0, -0.032, -0.085)], [0.014, 0.014, 0.01], 8), fitting, 0))
    else:
        made.append(finish(sweep("guard", [(0, -0.1, 0.068), (0, -0.05, 0.064), (0, 0, 0.063), (0, 0.05, 0.064), (0, 0.1, 0.068)], [0.008, 0.0065, 0.009, 0.0065, 0.008], 8), fitting, 0))
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.024, depth=0.016, location=(0, 0, -0.075), rotation=(0, math.pi / 2, 0))
        bpy.ops.object.transform_apply()
        made.append(finish(bpy.context.object, fitting, 0))
    return made


def spear(wood, metal, long=2.3, head=0.26, below=1.0):
    return [pole("shaft", -below, long - below, 0.0145, wood, 0.012), blade("point", head, 0.055, 0.008, 0, metal, start=long - below + 0.06, point=0.72, fuller=False),
            finish(sweep("socket", [(0, 0, long - below - 0.05), (0, 0, long - below + 0.08)], [0.0185, 0.01], 10), metal, 0),
            finish(sweep("butt", [(0, 0, -below - 0.05), (0, 0, -below + 0.07)], [0.004, 0.017], 10), metal, 0)]


def axe(wood, metal, long=0.78, size=0.17, double=False, spike=False, below=0.25):
    top = long - below
    made = [pole("haft", -below, top + 0.04, 0.0155, wood)]
    for side in (-1, 1) if double else (-1,):
        outline = [(0.012, top - 0.045), (size * 0.55, top - 0.05), (size * 0.92, top - size * 0.72), (size * 1.02, top - size * 0.2), (size, top + size * 0.35), (size * 0.8, top + size * 0.5), (size * 0.45, top + 0.035), (0.012, top + 0.03)]
        verts, faces = [], []
        for e, z in outline:
            thin = 0.012 * max(0.05, 1 - e / size)
            verts += [(thin, side * e, z), (-thin, side * e, z)]
        n = len(outline)
        faces = [tuple(range(0, 2 * n, 2)), tuple(range(1, 2 * n, 2))] + [(2 * i, 2 * i + 1, (2 * i + 3) % (2 * n), (2 * i + 2) % (2 * n)) for i in range(n)]
        made.append(finish(mesh_object("axe", verts, faces), metal, 0, smooth=False))
    if spike:
        made.append(blade("spike", 0.3, 0.035, 0.008, 0, metal, start=top + 0.03, point=0.8, fuller=False))
    return made


def mace(metal):
    made = [pole("haft", -0.2, 0.42, 0.012, metal), finish(sweep("core", [(0, 0, 0.38), (0, 0, 0.5), (0, 0, 0.53)], [0.02, 0.02, 0.006], 10), metal, 0)]
    for k in range(7):
        a = 2 * math.pi * k / 7
        o = np.array([math.cos(a), math.sin(a), 0]); s = np.array([-o[1], o[0], 0]) * 0.003
        flange = [(0.015, 0.38), (0.05, 0.42), (0.055, 0.45), (0.04, 0.49), (0.015, 0.5)]
        verts = [o * r + [0, 0, z] + s * d for d in (-1, 1) for r, z in flange]
        faces = [(0, 1, 2, 3, 4), (5, 6, 7, 8, 9)] + [(i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)]
        made.append(finish(mesh_object("flange", verts, faces), metal, 0, smooth=False))
    return made


def bow(wood, string, long=1.25, recurve=True, grip=None):
    """Held at the grip, the string towards +Y (the archer)."""
    half = long / 2
    def line(t):
        s = abs(t)
        # A recurve bends to the archer and its tips lead away again, in one smooth line.
        belly = 0.17 * s ** 1.6 if not recurve else 0.21 * s ** 1.5 - 0.075 * (max(0, s - 0.6) / 0.4) ** 2 - 0.012 * math.sin(s * math.pi)
        return (0, belly, half * t * (1 - 0.04 * s))
    ts = np.linspace(-1, 1, 48)
    made = [finish(sweep("bow", [line(t) for t in ts], [0.0125 * (1 - 0.55 * abs(t)) + 0.003 for t in ts], 10, 0.75 if not recurve else 1.35), wood, 0)]
    made.append(finish(sweep("string", [line(-0.97), (0, line(0.97)[1], 0), line(0.97)], [0.0016] * 3, 5), string, 0))
    made.append(finish(sweep("wrap", [(0, line(t)[1], half * t) for t in (-0.1, 0, 0.1)], [0.0185] * 3, 10), grip or string, 0))
    return made


def arrow(wood, metal, feather, long=0.78):
    made = [pole("arrow", 0, long, 0.0042, wood), blade("arrowhead", 0.045, 0.018, 0.003, 0, metal, start=long - 0.005, point=0.9, fuller=False)]
    for k in range(3):
        a = 2 * math.pi * k / 3
        o = np.array([math.cos(a), math.sin(a), 0])
        made.append(finish(mesh_object("feather", [o * 0.004 + [0, 0, 0.02], o * 0.02 + [0, 0, 0.03], o * 0.018 + [0, 0, 0.1], o * 0.004 + [0, 0, 0.13]], [(0, 1, 2, 3)]), feather, 0.0008, smooth=False))
    return made


def quiver(leather, wood, metal, feather, count=11, seed=2):
    rng = np.random.default_rng(seed)
    made = [finish(sweep("quiver", [(0, 0, 0), (0, 0, 0.25), (0, 0, 0.5)], [0.042, 0.052, 0.062], 18), leather, 0)]
    for _ in range(count):
        shaft = arrow(wood, metal, feather)
        x, y = rng.uniform(-0.032, 0.032, 2)
        lean = Matrix.Translation((x, y, 0.8 + rng.uniform(-0.01, 0.06))) @ Matrix.Rotation(math.pi + rng.uniform(-0.09, 0.09), 4, "X")
        for part in shaft:
            part.data.transform(lean)
        made += shaft
    return made


def crossbow(wood, metal, string, fitting):
    """The stock lies along -Y, away from the chest; the grip is under the trigger."""
    made = [finish(sweep("stock", [(0, 0.34, -0.012), (0, 0.2, 0.0), (0, 0.0, 0.012), (0, -0.25, 0.016), (0, -0.46, 0.018)], [0.034, 0.026, 0.02, 0.021, 0.02], 10, 0.85), wood, 0)]
    limbs = lambda t: (0.36 * t, -0.44 + 0.13 * abs(t) ** 1.7, 0.03)
    ts = np.linspace(-1, 1, 30)
    made.append(finish(sweep("limbs", [limbs(t) for t in ts], [0.0135 * (1 - 0.5 * abs(t)) for t in ts], 8), metal, 0))
    made.append(finish(sweep("string", [limbs(-0.97), (0, -0.16, 0.036), limbs(0.97)], [0.0024] * 3, 6), string, 0))
    made.append(finish(sweep("stirrup", [(0.03, -0.46, 0.02), (0.045, -0.53, 0.02), (0, -0.57, 0.02), (-0.045, -0.53, 0.02), (-0.03, -0.46, 0.02)], [0.005] * 5, 6), metal, 0))
    made.append(finish(sweep("trigger", [(0, 0.0, 0.0), (0, 0.03, -0.045), (0, 0.15, -0.06)], [0.005, 0.005, 0.004], 6), metal, 0))
    made.append(finish(sweep("binding", [(0, -0.4, 0.02), (0, -0.46, 0.02)], [0.028, 0.028], 12), string, 0))
    made.append(ball((0, -0.155, 0.032), 0.013, fitting))
    return made


def banner(wood, flag, fitting, long=3.3, below=1.1, size=(0.62, 1.05)):
    """A standard: cloth on a crossbar, swallow-tailed, moving a little in the wind."""
    top = long - below
    made = [pole("staff", -below, top, 0.016, wood, 0.013), ball((0, 0, top + 0.03), 0.034, fitting, 16), blade("finial", 0.16, 0.05, 0.006, 0, fitting, start=top + 0.04, point=0.8, fuller=False)]
    made.append(finish(sweep("crossbar", [(-size[0] / 2 - 0.04, -0.02, top - 0.09), (size[0] / 2 + 0.04, -0.02, top - 0.09)], [0.011, 0.011], 8), wood, 0))
    made += [ball((s * (size[0] / 2 + 0.05), -0.02, top - 0.09), 0.017, fitting, 10) for s in (-1, 1)]
    rows, cols = 44, 30
    verts, edges, us, vs = [], [], [], []
    for i in range(rows):
        t = i / (rows - 1)
        for j in range(cols):
            u = j / (cols - 1) - 0.5
            tail = 1 + 0.2 * (abs(u) * 2 - 0.5) * smoothstep(0.55, 1, t)
            wave = (0.05 * math.sin(u * 7 + t * 5) + 0.03 * math.sin(u * 13 - t * 7)) * t ** 0.7 + 0.1 * t ** 2
            verts.append((u * size[0] * (1 - 0.03 * t), -0.035 + wave, top - 0.1 - t * size[1] * tail))
            us.append(u * size[0]); vs.append(-t * size[1])
            edges.append(min(0.5 - abs(u), (1 - t) * size[1] / size[0]) * size[0] / 0.06)
    ob = mesh_object("flag", verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    weave(ob, np.array(us), np.array(vs) + size[1] * 0.45)
    attribute(ob, "edge", np.array(edges))
    made.append(finish(ob, flag, 0.0015))
    return made


def pennon(flag, at, long=0.5, high=0.2):
    """A small streaming flag below a lance's head; it flies back, towards +Y."""
    rows, cols, verts = 26, 9, []
    for i in range(rows):
        t = i / (rows - 1)
        for j in range(cols):
            u = j / (cols - 1) - 0.5
            notch = long * (1 - 0.35 * (1 - abs(u) * 2) * 1.0)
            verts.append((0.045 * math.sin(t * 7 + u) * t, 0.012 + notch * t, at + u * high * (1 - 0.35 * t) - 0.05 * t * t))
    ob = mesh_object("pennon", verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    co = coordinates(ob.data)
    weave(ob, co[:, 1], co[:, 2])
    attribute(ob, "edge", np.minimum(0.5 - np.abs(np.tile(np.linspace(-0.5, 0.5, cols), rows)), np.repeat(1 - np.linspace(0, 1, rows), cols) * 2) * high / 0.045)
    return [finish(ob, flag, 0.0015)]


def scabbard(leather, fitting, long=0.8, curve=0.0, wide=0.05, grip_=None):
    """Hangs point down from its mouth at the origin. With `grip_`, the sword is in it."""
    ts = np.linspace(0, 1, 26)
    line = lambda t: (0, curve * t * t * long, -t * long)
    made = [finish(sweep("scabbard", [line(t) for t in ts], [wide * 0.62 * (1 - 0.35 * t) for t in ts], 12, 0.42), leather, 0)]
    for a, b in ((0.0, 0.05), (0.28, 0.32), (0.9, 1.0)):
        made.append(finish(sweep("mount", [line(a), line((a + b) / 2), line(b)], [wide * 0.66 * (1 - 0.35 * t) for t in (a, (a + b) / 2, b)], 12, 0.5), fitting, 0))
    if grip_:
        made.append(finish(sweep("hilt", [(0, 0, 0.02), (0, -0.004, 0.08), (0, -0.018, 0.125)], [0.014, 0.0125, 0.012], 10), grip_, 0))
        made.append(finish(sweep("guard", [(0, -0.07, 0.016), (0, 0, 0.012), (0, 0.07, 0.016)], [0.008, 0.008, 0.008], 8), fitting, 0))
        made.append(ball((0, -0.026, 0.135), 0.015, fitting))
    return made


def hammer(wood, metal, long=0.7, head=0.15, size=0.05):
    made = [pole("haft", -0.16, long - 0.16, 0.0155, wood)]
    z = long - 0.2
    verts = [(x * size * 0.5, y * head * 0.5, z + h * size * 0.5) for x in (-1, 1) for y in (-1, 1) for h in (-1, 1)]
    ob = mesh_object("head", verts, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    made.append(finish(ob, metal, 0, smooth=False))
    return made


def mattock(wood, metal, long=1.0):
    """For field, quarry and forest alike: a broad blade ahead, a pick behind."""
    made = [pole("haft", -0.52, long - 0.52, 0.016, wood, 0.02)]
    z = long - 0.56
    rings = [(-0.24, 0.05, 0.004, -0.05), (-0.13, 0.034, 0.01, -0.015), (-0.03, 0.026, 0.026, 0), (0.03, 0.026, 0.026, 0), (0.12, 0.014, 0.018, -0.012), (0.22, 0.003, 0.004, -0.04)]
    verts = [(x * wide, y, z + drop + h * thick) for y, wide, thick, drop in rings for x, h in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    faces = [(k * 4 + i, k * 4 + (i + 1) % 4, k * 4 + 4 + (i + 1) % 4, k * 4 + 4 + i) for k in range(len(rings) - 1) for i in range(4)]
    made.append(finish(mesh_object("head", verts, faces + [(3, 2, 1, 0), (20, 21, 22, 23)]), metal, 0, smooth=False))
    return made


# How far from its nock an arrow is carried.
CARRIED = 0.46


def fire_arrow(wood, metal, feather, tow, cord, ember):
    """Tow soaked in pitch is wound behind the head; `wick` marks where it burns."""
    made = arrow(wood, metal, feather, 1.04)
    low, high = 0.86, 0.99
    made += [finish(sweep("wick", [(0, 0, low + (high - low) * t) for t in (0, 0.12, 0.35, 0.65, 0.88, 1)], [0.006, 0.016, 0.0225, 0.0235, 0.017, 0.005], 20), tow, 0)]
    # The winding, loose enough to leave ridges for the fire to sit in.
    for turns, lean, material, thick in ((5.5, 0.0, cord, 0.0028), (4.5, 1.7, ember, 0.0034)):
        ts = np.linspace(0.1, 0.9, 90)
        wide = np.interp(ts, [0, 0.12, 0.35, 0.65, 0.88, 1], [0.006, 0.016, 0.0225, 0.0235, 0.017, 0.005]) + 0.0008
        made.append(finish(sweep("winding", [(w * math.cos(lean + turns * 2 * math.pi * t), w * math.sin(lean + turns * 2 * math.pi * t), low + (high - low) * t) for t, w in zip(ts, wide)], [thick] * 90, 5), material, 0))
    return made


def carried(shaft):
    """Moves an arrow so that the fist holds it near its middle."""
    for part in shaft:
        part.data.transform(Matrix.Translation((0, 0, -CARRIED)))
    return shaft


def lamp(metal, light):
    """A pierced brass lamp on a chain, hanging from the fist."""
    made = [finish(sweep("chain", [(0, 0, 0.0), (0, 0, -0.16)], [0.003, 0.003], 6), metal, 0), ball((0, 0, -0.27), 0.03, light, 12)]
    for a in range(8):
        w = a * math.pi / 4
        made.append(finish(sweep("rib", [(0, 0, -0.16), (0.045 * math.cos(w), 0.045 * math.sin(w), -0.2), (0.055 * math.cos(w), 0.055 * math.sin(w), -0.27), (0.04 * math.cos(w), 0.04 * math.sin(w), -0.34)], [0.004] * 4, 6), metal, 0))
    made.append(finish(sweep("foot", [(0, 0, -0.33), (0, 0, -0.345), (0, 0, -0.36)], [0.045, 0.05, 0.03], 16), metal, 0))
    made.append(finish(sweep("lid", [(0, 0, -0.15), (0, 0, -0.18), (0, 0, -0.205)], [0.008, 0.03, 0.05], 16), metal, 0))
    return made


def bag(leather, fitting, size=(0.24, 0.1, 0.2)):
    """A satchel with a flap; the origin is the middle of its top."""
    rows, cols, verts = 15, 28, []
    for i in range(rows):
        t = i / (rows - 1)
        for j in range(cols):
            a = 2 * math.pi * j / cols
            p = 5
            r = (abs(math.sin(a)) ** p + abs(math.cos(a)) ** p) ** (-1 / p)
            swell = 0.72 + 0.28 * math.sin(math.pi * min(1, t * 0.8 + 0.12))
            verts.append((math.sin(a) * r * size[0] / 2 * (0.94 + 0.06 * swell), -math.cos(a) * r * size[1] / 2 * swell, -t * size[2]))
    faces = [(i * cols + j, i * cols + (j + 1) % cols, (i + 1) * cols + (j + 1) % cols, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols)] + [tuple(range(cols)), tuple(range((rows - 1) * cols, rows * cols))]
    flap = [(x * size[0] * 0.52, y, z) for y, z in ((size[1] * 0.35, 0.004), (0, 0.012), (-size[1] * 0.42, 0.004), (-size[1] * 0.56, -size[2] * 0.25), (-size[1] * 0.58, -size[2] * 0.6)) for x in (-1, -0.5, 0, 0.5, 1)]
    cover = mesh_object("flap", flap, [(i * 5 + j, i * 5 + j + 1, i * 5 + j + 6, i * 5 + j + 5) for i in range(4) for j in range(4)])
    return [finish(mesh_object("bag", verts, faces), leather, 0), piping(cover, leather, 0.004), finish(cover, leather, 0.004), ball((0, -size[1] * 0.6, -size[2] * 0.55), 0.011, fitting)]


def baldric(frame, material, out=0.012, wide=0.045, side=1, low=None):
    """A strap from one shoulder to the other hip, over whatever is worn."""
    low = low or frame.hip + 0.04
    n, verts = 120, []
    for j in range(n):
        a = 2 * math.pi * j / n
        level = 0.5 + 0.5 * math.cos(a - side * math.pi / 2)
        z = low + (frame.neck - 0.045 - low) * level
        angles, way, r = frame.hull(z, out)
        k = np.interp(a, angles, r)
        # On top of the shoulder it lies near the neck.
        k = k * (1 - 0.35 * float(smoothstep(0.8, 1.0, level)))
        p = np.array([math.sin(a) * k + CENTRE[0], -math.cos(a) * k + CENTRE[1], z])
        verts += [p - [0, 0, wide / 2], p + [0, 0, wide / 2]]
    ob = mesh_object("baldric", verts, [(2 * j, 2 * ((j + 1) % n), 2 * ((j + 1) % n) + 1, 2 * j + 1) for j in range(n)])
    relax(ob, 2)
    return [finish(trunk_only(borrow(ob, frame)), material, 0.004)]


def apron(frame, material, strap_, low=None):
    """Work leather over chest and thighs."""
    low = low or frame.knee + 0.06
    high = frame.shoulder - 0.1
    rows, cols, verts = 46, 27, []
    reach = None
    for i in range(rows):
        z = high - (high - low) * i / (rows - 1)
        angles, way, r = frame.hull(z, 0.012)
        if z < frame.waist:
            reach = r if reach is None else np.maximum(reach, r)
            r = reach
        half = 0.42 + 0.62 * float(smoothstep(frame.waist + 0.16, frame.waist, z))
        for j in range(cols):
            a = (j / (cols - 1) - 0.5) * 2 * half
            k = np.interp(a % (2 * math.pi), angles, r)
            verts.append((CENTRE[0] + math.sin(a) * k, CENTRE[1] - math.cos(a) * k, z))
    ob = mesh_object("apron", verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    relax(ob, 4)
    co = coordinates(ob.data)
    below = smoothstep(frame.waist, frame.crotch - 0.05, co[:, 2])
    left = smoothstep(-0.13, 0.13, co[:, 0])
    weigh(ob, {"spine_02": 1 - below - 0, "thigh_l": below * left, "thigh_r": below * (1 - left)})
    bind(ob, frame)
    return [dressed(piping(ob, strap_, 0.004), frame), finish(ob, material, 0.005)]


def shield(kind, face, back, rim, boss=None, size=0.42):
    """Seen from outside along -Y; the grip lies at the origin behind it."""
    n, rings = 72, 14
    def outline(a):
        x, z = math.sin(a), math.cos(a)
        if kind == "round":
            return x * size, z * size
        if kind == "kite":
            return x * size * 0.66 * (1 if z > 0 else (1 - (-z) ** 2.2 * 0.55)), z * size * (0.72 if z > 0 else 1.45)
        p = 7
        r = (abs(x) ** p + abs(z) ** p) ** (-1 / p)
        return x * r * size * 0.62, z * r * size * 1.35
    dish = 0.09 if kind == "round" else 0.0
    bow = {"round": 0.0, "kite": 0.9, "tower": 0.75}[kind]
    def point(a, r, off):
        x, z = outline(a)
        x, z = x * r, z * r
        y = -0.03 + dish * r * r + bow * x * x + off
        return (x, y, z)
    made = []
    for name, off, material in (("front", 0.0, face), ("back", 0.012, back)):
        verts = [point(0, 0, off)] + [point(2 * math.pi * j / n, i / rings, off) for i in range(1, rings + 1) for j in range(n)]
        faces = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)] + [(1 + (i - 1) * n + j, 1 + (i - 1) * n + (j + 1) % n, 1 + i * n + (j + 1) % n, 1 + i * n + j) for i in range(1, rings) for j in range(n)]
        ob = mesh_object(name, verts, faces)
        layer = ob.data.uv_layers.new(name="weave")
        for loop in ob.data.loops:
            v = verts[loop.vertex_index]
            layer.data[loop.index].uv = (v[0], v[2])
        r = np.array([0] + [i / rings for i in range(1, rings + 1) for _ in range(n)])
        attribute(ob, "edge", (1 - r) * size * 0.8 / 0.055)
        made.append(finish(ob, material, 0))
    edge = [point(2 * math.pi * j / 72, 1, 0.006) for j in range(72)]
    rope = sweep("rim", [*edge, edge[0]], [0.0115] * 73, 8)
    made.append(finish(rope, rim, 0))
    if boss:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=size * 0.2)
        ob = bpy.context.object
        ob.scale = (1, 0.62, 1)
        ob.location = (0, -0.028, 0)
        bpy.ops.object.transform_apply()
        made.append(finish(ob, boss, 0))
        for j in range(12):
            a = 2 * math.pi * j / 12
            x, y, z = point(a, 0.9 if kind != "round" else 0.9, -0.002)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.008, location=(x, y, z))
            bpy.ops.object.transform_apply()
            made.append(finish(bpy.context.object, boss, 0))
    return made


# ── Into the hands ──

def grip(frame, side):
    """A matrix from weapon space to the rest pose of a hand: Z along the fist, -Y away from the knuckles."""
    wrist, middle = frame.bone(f"hand_{side}"), frame.bone(f"middle_01_{side}")
    index, pinky, thumb = frame.bone(f"index_01_{side}"), frame.bone(f"pinky_01_{side}"), frame.bone(f"thumb_03_{side}")
    way = (middle - wrist) / np.linalg.norm(middle - wrist)
    up = index - pinky
    up -= way * (up @ way); up /= np.linalg.norm(up)
    palm = np.cross(way, up)
    if palm @ (thumb - middle) < 0:
        palm = -palm
    at = middle - way * 0.008 + palm * 0.034
    forward = -way
    side_axis = np.cross(forward, up)
    return Matrix(((*[side_axis[0], forward[0], up[0]], at[0]), (*[side_axis[1], forward[1], up[1]], at[1]), (*[side_axis[2], forward[2], up[2]], at[2]), (0, 0, 0, 1)))


def hold(parts, frame, side, turn=0.0, tilt=0.0, slide=0.0):
    """`turn` spins the weapon in the fist, `tilt` leans it out of the fist, in degrees."""
    place = grip(frame, side) @ Matrix.Rotation(math.radians(tilt), 4, "X") @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Translation((0, 0, slide))
    for part in parts:
        part.data.transform(place)
        part["gear"] = "held"
        rigid(part, frame, f"hand_{side}")
    return parts


def strap(parts, frame, side="l", out=0.05, drop=0.0, lean=0.0):
    """A shield on the forearm, its face outward."""
    a, b = frame.bone(f"lowerarm_{side}"), frame.bone(f"hand_{side}")
    way = (b - a) / np.linalg.norm(b - a)
    outward = np.array([1.0 if side == "l" else -1.0, -0.15, 0.55])
    outward -= way * (outward @ way); outward /= np.linalg.norm(outward)
    up = -way  # Towards the elbow: level once the forearm is bent.
    x = np.cross(-outward, -up)
    place = Matrix(((x[0], -outward[0], 0, 0), (x[1], -outward[1], 0, 0), (x[2], -outward[2], 0, 0), (0, 0, 0, 1)))
    # Columns: shield X along the forearm, -Y outward, Z across it.
    across = np.cross(way, -outward)
    middle = a + (b - a) * 0.6 + outward * out + across * drop
    place = Matrix(((way[0], -outward[0], across[0], middle[0]), (way[1], -outward[1], across[1], middle[1]), (way[2], -outward[2], across[2], middle[2]), (0, 0, 0, 1))) @ Matrix.Rotation(math.radians(lean), 4, "Y")
    if place.determinant() < 0:
        place = place @ Matrix.Scale(-1, 4, (0, 0, 1))
    for part in parts:
        part.data.transform(place)
        part["gear"] = "shield"
        rigid(part, frame, f"lowerarm_{side}")
    return parts


def hang(parts, frame, at, bone="pelvis", turn=(0, 0, 0)):
    place = Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn[2]), 4, "Z") @ Matrix.Rotation(math.radians(turn[1]), 4, "Y") @ Matrix.Rotation(math.radians(turn[0]), 4, "X")
    for part in parts:
        part.data.transform(place)
        part["gear"] = "hung"
        rigid(part, frame, bone)
    return parts


# ── Armor ──

def lamellar(frame, plate, lace, low=None, high=None, wide=0.03, tall=0.056, out=0.034, name="lamellar"):
    """Rows of small laced plates around the trunk. Lower rows lie over upper ones, as worn in the Levant."""
    low, high = low or frame.hip + 0.02, high or frame.shoulder - 0.03
    step = tall * 0.66
    rows = int((high - low) / step) + 1
    _, _, middle = frame.hull(frame.waist, out)
    count = int(2 * math.pi * middle.mean() / wide)
    outline = np.array([(-0.5, 0.42), (-0.4, 0.5), (0.4, 0.5), (0.5, 0.42), (0.5, -0.32), (0.3, -0.5), (-0.3, -0.5), (-0.5, -0.32)])
    n = len(outline)
    verts, faces, laces, knots = [], [], [], []
    for row in range(rows):
        z = low + row * step
        angles, way, r = frame.hull(z, out, evenness=8)
        ring = CENTRE + way * r[:, None]
        closed = np.vstack([ring, ring[:1]])
        along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))]
        size = along[-1] / count
        for k in range(count):
            at = (k + 0.5 * (row % 2)) * size
            p, q = (np.array([np.interp(x % along[-1], along, closed[:, i]) for i in (0, 1)]) for x in (at - size * 0.3, at + size * 0.3))
            mid = (p + q) / 2
            # Armholes and a dip for the neck.
            if z > frame.shoulder - 0.15 and abs(mid[0]) > 0.15 - 0.1 * max(0, z - frame.shoulder + 0.06):
                continue
            side = np.array([*(q - p), 0]); side /= np.linalg.norm(side)
            face = np.array([side[1], -side[0], 0])
            if face[:2] @ (mid - CENTRE) < 0:
                face = -face
            centre = np.array([*mid, z]) + face * 0.003 * (row % 2)
            base = len(verts)
            lean = lambda v: (0.5 - v) * 0.0075
            for depth, shrink in ((0.0, 1.0), (0.0028, 1.0), (0.0048, 0.7)):
                for u, v in outline * shrink:
                    verts.append(centre + side * u * size * 0.95 + [0, 0, v * tall] + face * (depth + lean(v) - 0.003 * (2 * u) ** 2))
            faces += [(base + i * n + j, base + i * n + (j + 1) % n, base + (i + 1) * n + (j + 1) % n, base + (i + 1) * n + j) for i in range(2) for j in range(n)]
            faces.append(tuple(base + 2 * n + j for j in range(n)))
            # Two thongs over the upper edge of each plate.
            for u in (-0.2, 0.2):
                b = len(laces)
                for v, d in ((0.52, 0.001), (0.44, 0.0068), (0.24, 0.0068), (0.18, 0.003)):
                    for w in (-0.0016, 0.0016):
                        laces.append(centre + side * (u * size + w) + [0, 0, v * tall] + face * (d + lean(v)))
                knots += [(b + 2 * i, b + 2 * i + 1, b + 2 * i + 3, b + 2 * i + 2) for i in range(3)]
    made = [finish(trunk_only(borrow(mesh_object(name, verts, faces), frame)), plate, 0, smooth=False),
            finish(trunk_only(borrow(mesh_object("laces", laces, knots), frame)), lace, 0.0012, smooth=False)]
    return made


def lames(frame, metal, side, count=4, size=0.088, name="pauldron", trim=None):
    """Overlapping bent plates over a shoulder."""
    a, b = frame.bone(f"upperarm_{side}"), frame.bone(f"lowerarm_{side}")
    way = (b - a) / np.linalg.norm(b - a)
    made = []
    sign = 1 if side == "l" else -1
    outward = np.array([sign, 0, 0.9]); outward -= way * (outward @ way); outward /= np.linalg.norm(outward)
    across = np.cross(way, outward)
    for k in range(count):
        at = a + way * (-0.035 + k * 0.036)
        r0, r1 = size * (1 - 0.03 * k), size * (1.08 - 0.03 * k)
        rows, cols = (9 if k == 0 else 5), 28
        verts = []
        for i in range(rows):
            t = i / (rows - 1)
            r = size * math.sin((0.25 + 0.75 * t) * math.pi / 2) * 1.05 if k == 0 else r0 + (r1 - r0) * t
            for j in range(cols):
                g = (j / (cols - 1) - 0.5) * math.radians(212)
                # The lower edge is cut in an arch.
                dip = 0.012 * math.cos(g * 0.85) * t
                verts.append(at + way * (t * 0.05 + dip - (0.03 * (1 - t) if k == 0 else 0)) + outward * math.cos(g) * r + across * math.sin(g) * r)
        ob = mesh_object(name, verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
        made += [piping(ob, trim or metal, 0.0024), finish(ob, metal, 0.0022)]
        for g in (-1.5, -0.5, 0.5, 1.5):
            made.append(ball(at + way * 0.012 + (outward * math.cos(g) + across * math.sin(g)) * (r0 + 0.005 if k else size * 0.72), 0.0036, trim or metal, 8))
    for ob in made:
        rigid(ob, frame, f"upperarm_{side}")
    return made


def cuirass(frame, metal, out=0.03, low=None, name="cuirass", ridge=0.014, trim=None, layers=()):
    """Breast and back plate, beaten to the shape of the chest."""
    made = piece(frame, name, levels=2)
    low = low or frame.waist + 0.005
    relax(made, 30)
    def field(co):
        neck = (np.hypot(co[:, 0] / 1.1, co[:, 1] + 0.03 + np.clip(frame.neck - co[:, 2], 0, 0.1) * 0.5) - 0.088)
        neck = np.where(co[:, 2] > frame.neck - 0.09, neck, 1.0)
        # Armholes: round, deepest beside the chest.
        hole = np.hypot((np.abs(co[:, 0]) - 0.225) / 0.085, (co[:, 2] - frame.shoulder + 0.045) / 0.125) - 1
        return np.minimum.reduce([co[:, 2] - low + 0.03 * np.clip(-co[:, 1] * 6, 0, 1) * np.exp(-(co[:, 0] / 0.09) ** 2), neck, hole * 0.08, 0.2 - np.abs(co[:, 0]) + np.clip(frame.shoulder - 0.12 - co[:, 2], 0, 1)])
    cut(made, field)
    relax(made, 30)
    co = coordinates(made.data)
    chest = np.exp(-((co[:, 2] - frame.shoulder + 0.13) / 0.085) ** 2) * np.exp(-((np.abs(co[:, 0]) - 0.07) / 0.065) ** 2) * (co[:, 1] < -0.04) * 0.007
    swell = smoothstep(low, low + 0.18, co[:, 2]) * 0.012 + np.exp(-(co[:, 0] / 0.03) ** 2) * smoothstep(-0.03, -0.07, co[:, 1]) * ridge * 0.6 + chest
    inflate(made, out + swell)
    if layers:
        outside(made, layers, 0.01)
        relax(made, 6)
    trunk_only(made)
    attribute(made, "edge", np.full(len(coordinates(made.data)), 2.0))
    rim = dressed(piping(made, trim or metal, 0.0055, 8), frame)
    return [finish(made, metal, 0.003), rim]


def mirror(frame, metal, trim, layers, size=0.1, drop=0.185):
    """A round polished plate on the breast and one on the back, with a raised star: worn over mail or a breastplate."""
    tree = under([frame.body, *layers], arms=False)
    n, rings = 64, 18
    made = []
    for ahead in (-1, 1):
        middle = frame.shoulder - (drop if ahead < 0 else drop - 0.03)
        face = [tree.ray_cast((x, ahead, middle + z), (0, -ahead, 0))[0].y * ahead for x, z in ((0, 0), (0, 0.06), (0, -0.06), (0.06, 0), (-0.06, 0))]
        lean = (face[1] - face[2]) / 0.12
        # It rests on the highest of these points.
        rest = max(y - lean * z for y, z in zip(face, (0, 0.06, -0.06, 0, 0)))
        def at(x, z, up):
            r = math.hypot(x, z) / size
            high = 0.011 * (1 - r * r) + 0.004 * math.exp(-((r - 0.93) / 0.05) ** 2) + 0.002 * math.exp(-((r - 0.68) / 0.03) ** 2) + 0.007 * math.exp(-(r / 0.16) ** 4)
            return (x, ahead * (rest + lean * z + high + up), middle + z)
        place = lambda a, r, up=0.0: at(math.sin(a) * r * size, math.cos(a) * r * size, up)
        verts = [place(0, 0)] + [place(2 * math.pi * j / n, i / rings) for i in range(1, rings + 1) for j in range(n)]
        faces = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)] + [(1 + (i - 1) * n + j, 1 + (i - 1) * n + (j + 1) % n, 1 + i * n + (j + 1) % n, 1 + i * n + j) for i in range(1, rings) for j in range(n)]
        plate = mesh_object("mirror", verts, faces if ahead > 0 else [f[::-1] for f in faces])
        attribute(plate, "edge", np.full(len(verts), 2.0))
        made.append(finish(plate, metal, 0.002))
        made.append(finish(sweep("rim", [place(2 * math.pi * j / n, 1) for j in range(n + 1)], [0.0045] * (n + 1), 6), trim, 0))
        for turned in (0, 1):
            corners = [(math.sin(a) * 0.63 * size, math.cos(a) * 0.63 * size) for a in (math.pi * (k / 2 + turned / 4) for k in range(5))]
            line = [at(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, 0.0012) for (x0, z0), (x1, z1) in zip(corners, corners[1:]) for t in np.linspace(0, 1, 7)[:-1]]
            made.append(finish(sweep("star", [*line, line[0]], [0.0028] * (len(line) + 1), 6), trim, 0))
        for k in range(8):
            made.append(ball(place(math.pi * (k + 0.5) / 4, 0.81), 0.0034, trim, 8))
    for ob in made:
        rigid(ob, frame, "spine_03")
    return made


def plates_on(frame, metal, bone, tip, side, share, lift, cover=250, name="greave", trim=None):
    """A plate around part of a limb: bracers and greaves, shaped to the limb itself."""
    a, b = frame.bone(f"{bone}_{side}"), frame.bone(f"{tip}_{side}")
    long = np.linalg.norm(b - a)
    way = (b - a) / long
    sign = 1 if side == "l" else -1
    out = np.array([0, -1.0, 0]) if bone == "calf" else np.array([sign * 0.8, 0.2, 0.8])
    out -= way * (out @ way); out /= np.linalg.norm(out)
    across = np.cross(way, out)
    near = frame.skin[np.abs(np.sign(frame.skin[:, 0]) - sign) < 0.5]
    if bone == "calf":
        # Over boots and trousers.
        near = np.vstack([near] + [worn[worn[:, 0] * sign > 0] for worn in (coordinates(bpy.data.objects[key].data) for key in ("boots", "trousers"))])
    rows, cols, verts = 16, 30, []
    for i in range(rows):
        t = i / (rows - 1)
        s = share[0] + (share[1] - share[0]) * t
        at = a + (b - a) * s
        ring = near[np.abs((near - a) @ way - s * long) < 0.015]
        flat = ring - at; flat = flat[np.linalg.norm(flat, axis=1) < 0.11]
        for j in range(cols):
            g = (j / (cols - 1) - 0.5) * math.radians(cover)
            d = out * math.cos(g) + across * math.sin(g)
            reach = (flat @ d).max() if len(flat) else 0.06
            verts.append(at + d * (reach + lift + (0.01 if bone == "calf" else 0.005) * math.exp(-(g / 0.13) ** 2)))
    ob = mesh_object(name, verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    relax(ob, 2)
    made = [piping(ob, trim or metal, 0.0026), finish(ob, metal, 0.0025)]
    return [rigid(m, frame, f"{bone}_{side}") for m in made]


def quilted(objects, depth=0.006, width=0.045):
    """Turns a tunic into a padded jack: vertical channels, each stuffed. Use before gear goes on top."""
    for ob in objects[:2]:
        layer = ob.data.uv_layers.get("weave")
        u = np.zeros(len(ob.data.vertices))
        for loop in ob.data.loops:
            u[loop.vertex_index] = layer.data[loop.index].uv[0]
        inflate(ob, np.abs(np.sin(u / width * math.pi)) ** 0.6 * depth, 4)
    return objects
