"""The pictures on buttons, tabs and headings of the interface, where no order, building or good says what is meant.
Usage: python entries.py <out folder> [<name>...] [--samples 96] [--size 96]"""
import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import gear
import roster
from buildings import dress, rough, stand
from cloth import finish
from headgear import ball, mesh_object
from orders import picture
from things import arc, arrow, block, coins, gilt, hoop, parchment, put, slab, turned

OAK = (0.26, 0.13, 0.05)


def hourglass(w):
    """An hourglass: time runs on from where it stood."""
    oak, metal, sand = fabric.wood("oak", OAK), gilt(0.05), rough("grains", (0.9, 0.55, 0.16), (0.7, 0.36, 0.08), 30, 0.01)
    glass = fabric.plain("glass", (0.75, 0.9, 0.92), 0.03)
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.22
    bulb = [(0.05, 0), (0.07, 0.05), (0.2, 0.17), (0.29, 0.32), (0.3, 0.44), (0.26, 0.55)]
    parts = [turned("glass", [(r, -z) for r, z in reversed(bulb)] + bulb, glass)]
    parts += [turned("below", [(0.265, -0.54), (0.27, -0.44), (0.16, -0.32), (0, -0.2)], sand), turned("above", [(0.03, 0.03), (0.06, 0.06), (0.18, 0.18), (0.25, 0.3), (0, 0.27)], sand)]
    for s in (-1, 1):
        plate = [(0, 0), (0.4, 0), (0.43, 0.03), (0.43, 0.08), (0.37, 0.12), (0, 0.12)]
        parts += put([turned("plate", plate, oak)], (0, 0, s * 0.55), (0 if s > 0 else 180, 0, 0))
        parts.append(finish(gear.sweep("rim", arc((0, 0, s * 0.605), 0.43, 0, 360, up=(0, 1, 0), steps=64), [0.03] * 65, 8), metal, 0))
    for k in range(4):
        a = math.radians(45 + 90 * k)
        parts.append(finish(gear.sweep("post", [(math.cos(a) * 0.35, math.sin(a) * 0.35, z) for z in (-0.56, -0.3, 0, 0.3, 0.56)], [0.04, 0.03, 0.05, 0.03, 0.04], 12), oak, 0))
    return dict(turn=-12, pitch=12)


def campaign(w):
    """A map on the table of a commander, with flags where battles were won and a cross where the next one waits."""
    sheet, sea = parchment(), rough("sea", (0.06, 0.24, 0.27), (0.03, 0.15, 0.19), 5, 0.005)
    high = lambda x: 0.05 * math.sin(x * 5) + 0.05
    xs = np.linspace(-0.72, 0.72, 40)
    cloth = [(x, y, high(x)) for x in xs for y in (-0.62, 0.62)]
    finish(mesh_object("sheet", cloth, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(39)]), sheet, 0.014)
    for s in (-1, 1):
        finish(gear.sweep("roll", [(s * 0.78, -0.62, 0.1), (s * 0.78, 0.62, 0.1)], [0.1, 0.1], 24), sheet, 0)
        finish(gear.sweep("roller", [(s * 0.78, -0.72, 0.1), (s * 0.78, 0.72, 0.1)], [0.045, 0.045], 14), w.wood, 0)
    coast = [(x, -0.04 - 0.14 * math.sin(x * 6 + 1) - 0.25 * x) for x in np.linspace(-0.1, 0.62, 16)]
    water = [(x, y, high(x) + 0.018) for x, top in coast for y in (-0.55, top)]
    finish(mesh_object("sea", water, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(15)]), sea, 0.004)
    for x, y in ((-0.44, -0.16), (-0.33, -0.05), (-0.2, 0.03), (0.06, 0.16), (0.18, 0.22)):
        put([ball((0, 0, 0), 0.032, w.ruby, 12)], (x, y, high(x) + 0.02))
    for turn in (45, -45):
        put([block("cross", (0.24, 0.05, 0.02), (0, 0, 0), w.ruby, 0.004)], (0.42, 0.3, high(0.42) + 0.015), (0, 0, turn))
    for x, y in ((-0.5, -0.28), (-0.08, 0.1)):
        foot = high(x)
        finish(gear.sweep("staff", [(x, y, foot), (x, y, foot + 0.74)], [0.028, 0.022], 10), w.brass, 0)
        ball((x, y, foot + 0.76), 0.045, w.brass, 14)
        finish(mesh_object("flag", [(x + t * 0.46, y - 0.03 * math.sin(t * 6), foot + 0.72 - 0.34 * s - 0.03 * t) for t in np.linspace(0, 1, 12) for s in (0, 1)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(11)]), w.team_cord, 0.01)
    return dict(turn=-16, pitch=50)


def online(w):
    """A globe on its stand: the whole world is there to be fought."""
    metal = gilt(0.05)
    m = fabric.Mix("world")
    land = m.ramp(m.noise(2.6, 7, rough=0.6), 0.5, 0.53)
    world = m.done(m.blend(land, (0.012, 0.15, 0.2), m.blend(m.ramp(m.noise(6, 5), 0.4, 0.6), (0.62, 0.4, 0.17), (0.3, 0.27, 0.08))), 0.3, 0.0, m.bump(land, 0.6, 0.02))
    put([ball((0, 0, 0), 0.5, world, 64)], (0, 0, 0.86))
    lean = math.radians(23)
    up = (math.sin(lean), 0, math.cos(lean))
    finish(gear.sweep("meridian", arc((0, 0, 0.86), 0.58, 0, 360, across=(math.cos(lean), 0, -math.sin(lean)), up=up, steps=72), [0.034] * 73, 10), metal, 0)
    for s in (-1, 1):
        ball((up[0] * s * 0.58, 0, 0.86 + up[2] * s * 0.58), 0.065, metal, 18)
    turned("stand", [(0, 0), (0.36, 0), (0.38, 0.03), (0.34, 0.08), (0.14, 0.13), (0.07, 0.19), (0.09, 0.24), (0.05, 0.28), (0, 0.3)], fabric.wood("oak", OAK))
    return dict(turn=-10, pitch=12)


def maps(w):
    """A piece of land to build a world from: an oasis with a house on its shore."""
    stand("house", (0.42, 0.4), 0, (0.85, 0.85, 0.85))
    stand("palm_a", (-0.5, 0.5), 30, (0.95, 0.95, 0.95))
    stand("palm_b", (-0.8, 0.1), 200, (0.6, 0.6, 0.6))
    stand("bush_a", (-0.3, 0.2), 0, (1.0, 1.0, 1.0))
    stand("rock_a", (0.72, -0.55), 40, (0.55, 0.55, 0.55))
    dress(0.5)
    side = 2.0
    n = 61
    xs = np.linspace(-side, side, n)
    x, y = np.meshgrid(xs, xs, indexing="ij")
    pond = np.hypot((x + 0.35) / 1.15, (y + 0.75) / 0.85)
    z = 0.06 * np.sin(x * 1.7 + 1) * np.cos(y * 1.3) - 0.42 * np.clip(1.25 - pond, 0, 1) ** 0.6
    top = np.stack([x, y, z], -1).reshape(-1, 3).tolist()
    rim = [i * n for i in range(n)] + [(n - 1) * n + j for j in range(1, n)] + [i * n + n - 1 for i in range(n - 2, -1, -1)] + [j for j in range(n - 2, 0, -1)]
    low = [(top[i][0], top[i][1], -0.75) for i in rim]
    faces = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(n - 1) for j in range(n - 1)]
    land = finish(mesh_object("land", top, faces), rough("dune", (0.72, 0.45, 0.19), (0.52, 0.29, 0.105), 2, 0.05), 0)
    land.data.shade_smooth()
    k = len(rim)
    finish(mesh_object("earth", [top[i] for i in rim] + low, [(i, i + k, (i + 1) % k + k, (i + 1) % k) for i in range(k)]), rough("layers", (0.42, 0.22, 0.09), (0.2, 0.1, 0.045), 2.5, 0.15, (0.4, 0.4, 3)), 0, smooth=False)
    put([turned("pond", [(0, 0), (1.3, 0)], fabric.plain("water", (0.01, 0.24, 0.29), 0.06), 0.74)], (-0.35, -0.75, -0.1))
    return dict(turn=-36, pitch=30)


def chest(w, turned_back):
    """Where games are kept. Its lid stands `turned_back` degrees open."""
    oak, iron, metal = fabric.wood("oak", OAK), fabric.steel("iron", (0.2, 0.2, 0.22), 0.35, 0.3), gilt()
    wide, deep, high, wall = 1.2, 0.74, 0.5, 0.06
    for size, at in (((wide, wall, high), (0, -deep / 2, 0)), ((wide, wall, high), (0, deep / 2, 0)), ((wall, deep, high), (-wide / 2, 0, 0)), ((wall, deep, high), (wide / 2, 0, 0)), ((wide, deep, 0.28), (0, 0, 0))):
        block("board", size, at, oak, 0.01)
    for x in (-0.44, 0.44):
        block("band", (0.1, 0.03, high + 0.02), (x, -deep / 2 - 0.035, 0), iron, 0.008)
    block("edge", (wide + 0.1, 0.05, 0.08), (0, -deep / 2 - 0.02, high - 0.06), iron, 0.01)
    block("lock", (0.2, 0.05, 0.22), (0, -deep / 2 - 0.05, high - 0.26), metal, 0.02)
    # The lid: half a barrel, thrown back on its hinges.
    lid, sides = [], 20
    for r in (deep / 2 + 0.03, deep / 2 - 0.03):
        lid += [(x, -math.cos(a) * r, math.sin(a) * r * 0.8) for a in np.linspace(0, math.pi, sides) for x in (-wide / 2 - 0.03, wide / 2 + 0.03)]
    k = sides * 2
    faces = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(sides - 1)] + [(k + 2 * i, k + 2 * i + 2, k + 2 * i + 3, k + 2 * i + 1) for i in range(sides - 1)]
    faces += [(2 * i + s, 2 * i + 2 + s, k + 2 * i + 2 + s, k + 2 * i + s)[:: 1 if s == 0 else -1] for i in range(sides - 1) for s in (0, 1)] + [(0, k, k + 1, 1), (k - 2, k - 1, 2 * k - 1, 2 * k - 2)]
    top = [finish(mesh_object("lid", lid, faces), oak, 0, smooth=False)]
    for s in (-1, 1):
        # Its ends, so that one does not look through it.
        fan = [(s * (wide / 2 - 0.01), -math.cos(a) * deep / 2, math.sin(a) * deep / 2 * 0.8) for a in np.linspace(0, math.pi, sides)]
        top.append(finish(mesh_object("end", fan, [tuple(range(sides))[::s]]), oak, 0.03, smooth=False))
    for x in (-0.44, 0.44):
        ring = [(x, -math.cos(a) * (deep / 2 + 0.035), math.sin(a) * (deep / 2 + 0.035) * 0.8) for a in np.linspace(0, math.pi, 24)]
        top.append(finish(gear.sweep("hoop", ring, [0.05] * 24, 8), iron, 0))
    put(put(top, (0, -deep / 2, 0)), (0, deep / 2, high + 0.02), (-turned_back, 0, 0))


def load(w):
    """A chest thrown open, and it is not empty."""
    chest(w, 98)
    metal = gilt()
    for x, y, count in ((-0.36, -0.16, 5), (0.0, -0.18, 6), (0.36, -0.14, 5), (-0.2, 0.12, 6), (0.2, 0.12, 7)):
        put(coins(metal, 0, 0, count), (x, y, 0.27))
    put(coins(metal, 0, 0, 1), (0.16, -0.24, 0.5), (34, 12, 0))
    put(coins(metal, 0, 0, 1), (-0.24, -0.22, 0.5), (26, -20, 0))
    return dict(turn=-28, pitch=24)


def save(w):
    """The same chest, shut, with its key in the lock."""
    chest(w, 0)
    put(key(w), (0, -0.66, 0.35), (90, 0, 0), 0.42)
    return dict(turn=-28, pitch=24)


def cog(teeth, r, deep, metal):
    """A wheel of a mill, its face to the viewer."""
    out = [(math.sin(a) * s, math.cos(a) * s) for k in range(teeth) for a, s in ((2 * math.pi * (k + d) / teeth, r * h) for d, h in ((-0.3, 0.8), (-0.17, 1), (0.17, 1), (0.3, 0.8)))]
    n = len(out)
    inner = [(x / math.hypot(x, z) * r * 0.56, z / math.hypot(x, z) * r * 0.56) for x, z in out]
    verts = [(x, y, z) for y in (-deep / 2, deep / 2) for ring in (out, inner) for x, z in ring]
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces += [(i, n + i, n + j, j), (2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i), (i, j, 2 * n + j, 2 * n + i), (n + i, 3 * n + i, 3 * n + j, n + j)]
    wheel = finish(mesh_object("cog", verts, faces), metal, 0, smooth=False)
    edge = wheel.modifiers.new("edge", "BEVEL")
    edge.width, edge.segments, edge.limit_method, edge.angle_limit = r * 0.04, 2, "ANGLE", math.radians(40)
    parts = [wheel, *put([turned("hub", [(0, -deep * 0.65), (r * 0.2, -deep * 0.65), (r * 0.24, -deep * 0.5), (r * 0.24, deep * 0.5), (r * 0.2, deep * 0.65), (r * 0.1, deep * 0.65), (r * 0.1, deep * 0.5), (0, deep * 0.5)], metal)], turn=(90, 0, 0))]
    for k in range(5):
        parts += put([block("spoke", (r * 0.16, deep * 0.55, r * 0.5), (0, 0, r * 0.14), metal, r * 0.02)], turn=(0, 72 * k, 0))
    return parts


def settings(w):
    iron = fabric.steel("iron", (0.42, 0.43, 0.46), 0.28, 0.1, 0.1)
    put(cog(12, 0.6, 0.2, gilt(0.08)), (-0.16, 0, 0.12))
    put(cog(8, 0.38, 0.18, iron), (0.56, -0.05, -0.4), (0, 14, 0))
    return dict(turn=-24, pitch=12)


def credits(w):
    """The pen of whoever wrote it all down."""
    ink, metal = fabric.plain("ink", (0.008, 0.008, 0.02), 0.06), gilt(0.05)
    vane, pale = rough("vane", (0.86, 0.79, 0.66), (0.66, 0.56, 0.42), 9, 0.02, (1, 1, 0.3)), fabric.plain("quill", (0.8, 0.68, 0.46), 0.4)
    turned("well", [(0, 0), (0.33, 0), (0.37, 0.04), (0.38, 0.2), (0.33, 0.34), (0.2, 0.42), (0.17, 0.48), (0.21, 0.54), (0.19, 0.55), (0.14, 0.5), (0.14, 0.46)], fabric.plain("glaze", (0.01, 0.15, 0.19), 0.12))
    turned("ink", [(0, 0.49), (0.16, 0.49)], ink)
    for z, r in ((0.06, 0.375), (0.44, 0.205)):
        finish(gear.sweep("band", arc((0, 0, z), r, 0, 360, up=(0, 1, 0), steps=48), [0.026] * 49, 8), metal, 0)
    spine = lambda t: (0.16 * math.sin(t * 2.1) * t, 0, 1.55 * t)
    ts = np.linspace(0, 1, 30)
    parts = [finish(gear.sweep("quill", [spine(t) for t in ts], [0.03 * (1 - 0.8 * t) for t in ts], 10), pale, 0)]
    for s in (-1, 1):
        # Barbs of a feather: cut into tufts, and narrower on the side of the wind.
        wide = lambda t: (0.27 if s > 0 else 0.17) * max(0, math.sin(min(1, (t - 0.26) / 0.74) ** 0.62 * math.pi)) ** 0.7 * (1 - 0.18 * ((t * 7.3 + (0.3 if s > 0 else 0)) % 1))
        us = np.linspace(0.26, 1, 90)
        verts = [v for t in us for v in (spine(t), (spine(t)[0] + s * wide(t), 0.05 * wide(t), spine(t)[2] + wide(t) * 0.55))]
        parts.append(finish(mesh_object("vane", verts, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2)[::s] for i in range(89)]), vane, 0.012))
    put(parts, (-0.05, 0, 0.36), (-6, 24, 0))
    return dict(turn=-12, pitch=12)


def key(w):
    """Its bow up, its bit down, its flat side to the viewer."""
    metal = gilt(0.08)
    parts = [finish(gear.sweep("bow", arc((x, 0, z), 0.16, 0, 360, steps=40), [0.05] * 41, 10), metal, 0) for x, z in ((-0.17, 0.5), (0.17, 0.5), (0, 0.76))]
    parts += [finish(gear.sweep("shaft", [(0, 0, 0.42), (0, 0, 0.3), (0, 0, -0.72)], [0.09, 0.062, 0.062], 16), metal, 0), finish(gear.sweep("collar", [(0, 0, 0.22), (0, 0, 0.3)], [0.1, 0.1], 20), metal, 0)]
    return parts + [block("bit", size, at, metal, 0.015) for size, at in (((0.3, 0.09, 0.1), (0.17, 0, -0.66)), ((0.22, 0.09, 0.1), (0.14, 0, -0.5)), ((0.3, 0.09, 0.1), (0.17, 0, -0.34)), ((0.08, 0.09, 0.4), (0.1, 0, -0.66)))]


def controls(w):
    put(key(w), turn=(0, 38, 0))
    return dict(turn=-18, pitch=10)


def restart(w):
    """Around, and back to the beginning."""
    arrow(arc((0, 0, 0), 0.5, 62, -222), 0.22, (0.56, 0.4), gilt(), 0.06, 0.07)
    return dict(turn=-16, pitch=10)


def surrender(w):
    """A white flag."""
    cloth = rough("linen", (0.86, 0.84, 0.79), (0.7, 0.67, 0.6), 5, 0.02)
    finish(gear.sweep("staff", [(0, 0, -0.75), (0, 0, 0.72)], [0.045, 0.036], 14), w.pale, 0)
    ball((0, 0, 0.76), 0.06, w.brass, 16)
    across, down = np.linspace(0, 1, 40), np.linspace(0, 1, 24)
    verts = [(0.03 + 1.0 * u, 0.17 * math.sin(u * 9 + v * 1.6) * u ** 0.5, 0.66 - 0.72 * v - 0.1 * u * (1 - v) + 0.05 * math.sin(u * 5) * u) for v in down for u in across]
    finish(mesh_object("flag", verts, [(i * 40 + j, i * 40 + j + 1, (i + 1) * 40 + j + 1, (i + 1) * 40 + j) for i in range(23) for j in range(39)]), cloth, 0.012)
    return dict(turn=-14, pitch=8)


def crown(w):
    metal, velvet, sides, points = gilt(0.06), rough("velvet", (0.4, 0.02, 0.018), (0.2, 0.008, 0.008), 6, 0.03), 160, 8
    def top(a):
        # Tall points, and small ones between them.
        t = (a * points / (2 * math.pi)) % 1
        return 0.3 + 0.34 * max(0, 1 - abs(t - 0.5) * 3.1) + 0.12 * max(0, 1 - min(t, 1 - t) * 5)
    ring = [(math.sin(a), -math.cos(a), top(a)) for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    verts = [(x * r, y * r, z) for r, low in ((0.46, True), (0.5, False)) for x, y, h in ring for z in ((0 if low else h),)]
    finish(mesh_object("crown", verts, [(i, (i + 1) % sides, (i + 1) % sides + sides, i + sides) for i in range(sides)]), metal, 0.035, smooth=False)
    for z, r in ((0.03, 0.475), (0.2, 0.49)):
        finish(gear.sweep("band", arc((0, 0, z), r, 0, 360, up=(0, 1, 0), steps=72), [0.036] * 73, 10), metal, 0)
    for k in range(points):
        a = 2 * math.pi * (k + 0.5) / points
        ball((math.sin(a) * 0.5, -math.cos(a) * 0.5, 0.67), 0.055, metal, 18)
        put([ball((0, 0, 0), 0.062, w.ruby if k % 2 else fabric.plain("sapphire", (0.01, 0.07, 0.22), 0.07), 20)], (math.sin(a) * 0.5, -math.cos(a) * 0.5, 0.115))
    turned("cap", [(0.44, 0.05), (0.45, 0.25), (0.4, 0.42), (0.25, 0.53), (0, 0.57)], velvet)
    return dict(turn=-10, pitch=16)


def trophy(w):
    metal = gilt(0.08)
    turned("cup", [(0, 0.3), (0.05, 0.3), (0.06, 0.42), (0.1, 0.5), (0.26, 0.6), (0.37, 0.78), (0.41, 1.02), (0.43, 1.2), (0.46, 1.23), (0.43, 1.26), (0.39, 1.22), (0.36, 1.0), (0.3, 0.78), (0, 0.66)], metal)
    turned("foot", [(0, 0.16), (0.25, 0.16), (0.26, 0.2), (0.14, 0.26), (0.07, 0.34), (0.1, 0.39), (0.06, 0.44), (0, 0.44)], metal)
    turned("stand", [(0, 0), (0.32, 0), (0.33, 0.03), (0.3, 0.15), (0, 0.16)], fabric.wood("oak", OAK))
    for s in (-1, 1):
        finish(gear.sweep("handle", [(s * x, 0, z) for x, z in ((0.4, 1.1), (0.56, 1.15), (0.68, 1.04), (0.65, 0.85), (0.5, 0.74), (0.33, 0.7))], [0.035, 0.045, 0.05, 0.048, 0.042, 0.035], 12), metal, 0)
    put([ball((0, 0, 0), 0.085, w.ruby, 24)], (0, -0.4, 0.98))
    return dict(turn=-12, pitch=12)


def eye(w):
    """A spyglass: whoever holds it only watches."""
    metal, walnut = gilt(0.05), fabric.wood("walnut", (0.13, 0.045, 0.018))
    parts = [turned("barrel", [(0.19, -0.62), (0.19, -0.05)], walnut), turned("middle", [(0.14, -0.05), (0.14, 0.38)], metal), turned("end", [(0.1, 0.38), (0.1, 0.74)], metal),
             turned("glass", [(0, -0.64), (0.1, -0.645), (0.17, -0.63)], fabric.plain("glass", (0.04, 0.2, 0.26), 0.03))]
    for z, r, wide in ((-0.64, 0.19, 0.045), (-0.52, 0.19, 0.025), (-0.06, 0.18, 0.04), (0.37, 0.135, 0.032), (0.74, 0.1, 0.04)):
        parts.append(finish(gear.sweep("ring", arc((0, 0, z), r, 0, 360, up=(0, 1, 0), steps=48), [wide] * 49, 10), metal, 0))
    put(parts, turn=(38, 0, 62))
    return dict(turn=-24, pitch=14)


def history(w):
    """A sundial."""
    metal = gilt(0.1)
    turned("stone", [(0, 0), (0.62, 0), (0.64, 0.03), (0.64, 0.17), (0.6, 0.2), (0, 0.2)], rough("sandstone", (0.56, 0.37, 0.18), (0.38, 0.23, 0.1), 6, 0.03))
    turned("dial", [(0, 0.2), (0.53, 0.2), (0.53, 0.235), (0, 0.235)], metal)
    for k in range(12):
        put([block("hour", (0.035 if k % 3 else 0.06, 0.12, 0.02), (0, 0.43, 0.235), w.cord, 0.004)], turn=(0, 0, 30 * k))
    put([slab("gnomon", [(-0.34, 0), (0.24, 0), (0.24, 0.52)], 0.06, metal, 0.01)], (0, 0, 0.235), (0, 0, 90))
    return dict(turn=-32, pitch=34)


def graphics(w):
    """A framed painting of the view behind the menu."""
    wide, high, metal = 1.2, 0.8, gilt(0.12)
    scene = bpy.data.images.load(str(Path(__file__).parents[2] / "client/public/menu/view.webp"))
    m = fabric.Mix("painting")
    shown = m.node("ShaderNodeTexImage", Vector=m.node("ShaderNodeTexCoord").outputs["UV"])
    shown.image = scene
    canvas = finish(mesh_object("canvas", [(-wide / 2, 0, -high / 2), (wide / 2, 0, -high / 2), (wide / 2, 0, high / 2), (-wide / 2, 0, high / 2)], [(0, 1, 2, 3)]), m.done(shown.outputs[0], 0.5), 0, smooth=False)
    # The gate and the towers, without the empty side.
    for loop, at in zip(canvas.data.uv_layers.new(name="UVMap").data, ((0.38, 0.26), (0.8, 0.26), (0.8, 0.8), (0.38, 0.8))):
        loop.uv = at
    for size, at in (((wide + 0.26, 0.12, 0.13), (0, 0, high / 2)), ((wide + 0.26, 0.12, 0.13), (0, 0, -high / 2 - 0.13)), ((0.13, 0.12, high), (-wide / 2 - 0.065, 0, -high / 2)), ((0.13, 0.12, high), (wide / 2 + 0.065, 0, -high / 2))):
        block("frame", size, at, metal, 0.035)
    return dict(turn=-18, pitch=8)


def sound(w):
    """A kettledrum and its sticks."""
    hide, skin = gilt(0.16), rough("skin", (0.84, 0.72, 0.52), (0.68, 0.53, 0.34), 3, 0.01, shine=0.6)
    turned("kettle", [(0, 0), (0.14, 0), (0.3, 0.1), (0.46, 0.34), (0.5, 0.6), (0.5, 0.64)], hide)
    turned("head", [(0.52, 0.56), (0.525, 0.64), (0.5, 0.67), (0, 0.68)], skin)
    finish(gear.sweep("hoop", arc((0, 0, 0.585), 0.525, 0, 360, up=(0, 1, 0), steps=64), [0.035] * 65, 10), w.team_cord, 0)
    zigzag = [(math.sin(a) * r, -math.cos(a) * r, z) for k in range(24) for a, r, z in ((2 * math.pi * k / 24, 0.545 if k % 2 else 0.33, 0.57 if k % 2 else 0.1),)]
    finish(gear.sweep("cord", [*zigzag, zigzag[0]], [0.018] * 25, 8), w.team_cord, 0)
    for turn, x in ((62, -0.06), (118, 0.1)):
        put([finish(gear.sweep("stick", [(0, 0, 0), (0.72, 0, 0)], [0.032, 0.026], 12), w.pale, 0), ball((0, 0, 0), 0.075, w.pale, 20)], (x, -0.02, 0.77), (0, -16, turn - 90))
    return dict(turn=-12, pitch=28)


def accessibility(w):
    """Spectacles, as the master builder wears them."""
    metal, glass = gilt(0.05), fabric.plain("glass", (0.6, 0.9, 1.0), 0.03)
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.55
    for s in (-1, 1):
        finish(gear.sweep("rim", arc((s * 0.43, 0, 0), 0.31, 0, 360, steps=56), [0.065] * 57, 12), metal, 0)
        put([turned("lens", [(0, 0.02), (0.15, 0.015), (0.29, 0)], glass)], (s * 0.43, 0, 0), (90, 0, 0))
        finish(gear.sweep("arm", [(s * 0.74, 0, 0.06), (s * 0.79, 0.06, 0.07), (s * 0.79, 0.7, 0.07), (s * 0.78, 0.9, -0.08)], [0.034, 0.034, 0.028, 0.034], 10), metal, 0)
    finish(gear.sweep("bridge", [(-0.14, 0, 0.1), (-0.07, -0.02, 0.19), (0.07, -0.02, 0.19), (0.14, 0, 0.1)], [0.042] * 4, 12), metal, 0)
    return dict(turn=-26, pitch=22)


def bag(w):
    """The pack of a traveller: a satchel with a blanket rolled on top."""
    hide, dark, metal = fabric.leather("hide", (0.17, 0.062, 0.02), 0.45, 0.0), fabric.leather("strap", (0.05, 0.02, 0.01), 0.45, 0.0), gilt(0.05)
    block("body", (0.98, 0.5, 0.84), (0, 0, 0), hide, 0.16)
    block("lid", (1.04, 0.58, 0.16), (0, -0.01, 0.72), hide, 0.07)
    put([slab("flap", [(-0.5, 0.0), (-0.5, -0.24), (-0.3, -0.42), (0.3, -0.42), (0.5, -0.24), (0.5, 0.0)], 0.07, hide, 0.03)], (0, -0.28, 0.82), (-3, 0, 0))
    block("pocket", (0.6, 0.16, 0.3), (0, -0.28, 0.06), hide, 0.06)
    for x in (-0.3, 0.3):
        block("band", (0.12, 0.05, 0.72), (x, -0.325, 0.16), dark, 0.015)
        finish(gear.sweep("loop", [(x, 0.17 * math.sin(a), 1.02 - 0.17 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 33)], [0.042] * 33, 8), dark, 0)
        put([block("bar", (0.2, 0.05, 0.05), (0, 0, z), metal, 0.014) for z in (0, 0.14)] + [block("side", (0.05, 0.05, 0.19), (s * 0.078, 0, 0), metal, 0.014) for s in (-1, 1)], (x, -0.36, 0.42))
    finish(gear.sweep("blanket", [(x, 0, 1.02) for x in (-0.62, -0.6, -0.3, 0.3, 0.6, 0.62)], [0.13, 0.15, 0.15, 0.15, 0.15, 0.13], 32), w.team_plain, 0)
    return dict(turn=-24, pitch=14)


def heart(w):
    """A ruby."""
    rows, sides, verts = 16, 96, []
    for p in np.linspace(-math.pi / 2, math.pi / 2, rows):
        size = math.cos(p) ** 0.7
        verts += [(0.034 * 16 * math.sin(a) ** 3 * size, 0.24 * math.sin(p), 0.034 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a) + 2.5) * size) for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    finish(mesh_object("heart", verts, [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for i in range(rows - 1) for j in range(sides)]), fabric.plain("ruby", (0.5, 0.008, 0.016), 0.12), 0)
    return dict(turn=-18, pitch=10)


def stamina(w):
    slab("bolt", [(0.1, 0.8), (-0.42, -0.1), (-0.06, -0.1), (-0.2, -0.8), (0.42, 0.16), (0.05, 0.16), (0.32, 0.8)], 0.22, gilt(0.06), 0.05)
    return dict(turn=-20, pitch=8)


def chat(w):
    """A letter under seal."""
    paper = parchment()
    wide, high = 1.2, 0.82
    block("letter", (wide, 0.07, high), (0, 0, -high / 2), paper, 0.012)
    put([slab("flap", [(-wide / 2, 0), (wide / 2, 0), (0, -0.52)][::-1], 0.035, paper, 0.008)], (0, -0.05, high / 2), (-3, 0, 0))
    for s in (-1, 1):
        finish(gear.sweep("fold", [(s * wide / 2, -0.04, -high / 2), (s * 0.06, -0.045, -0.04)], [0.009, 0.009], 6), w.cord, 0)
    put([turned("seal", [(0, 0.05), (0.1, 0.05), (0.115, 0.06), (0.14, 0.055), (0.165, 0.03), (0.155, 0.0)], fabric.plain("wax", (0.4, 0.014, 0.012), 0.3), 1.0, 40)], (0, -0.08, -0.08), (90, 0, 0), 1.25)
    return dict(turn=-18, pitch=12)


def alliance(w):
    """Two rings, one through the other."""
    for x, turn, metal in ((-0.26, 20, gilt(0.05)), (0.26, -70, fabric.steel("silver", (0.66, 0.67, 0.7), 0.16, 0.0, 0.05))):
        put([hoop(0.43, 0.085, metal)], (x, 0, 0), (90, 0, turn))
    return dict(turn=-8, pitch=24)


def sun(w):
    """A gilt sun, as on the face of an old clock."""
    metal = gilt(0.1)
    rays = [(math.sin(a) * r, math.cos(a) * r) for k in range(16) for a, r in ((math.pi * 2 * (k - 0.5) / 16, 0.43), (math.pi * 2 * k / 16, 0.86 if k % 2 == 0 else 0.68))]
    slab("rays", rays, 0.1, metal, 0.02)
    put([turned("face", [(0.44, 0), (0.44, 0.06), (0.4, 0.1), (0.36, 0.1), (0.34, 0.08), (0.3, 0.13), (0.2, 0.19), (0.1, 0.215), (0, 0.22)], metal)], (0, -0.03, 0), (90, 0, 0))
    return dict(turn=-16, pitch=10)


def moon(w):
    """And its silver moon, beaten to a ridge along the middle."""
    # The hollow side is a circle of its own, which meets the round one in both horns.
    n, aside, verts = 160, 0.28, []
    hollow = math.hypot(0.72 * math.cos(math.radians(40)) - aside, 0.72 * math.sin(math.radians(40)))
    for a in np.radians(np.linspace(40, 320, n)):
        x, z = math.cos(a), math.sin(a)
        thick = 0.72 - aside * x - math.sqrt(hollow ** 2 - (aside * z) ** 2)
        for r, y in ((0.72, 0.05), (0.72, -0.03), (0.72 - thick * 0.46, -0.03 - thick * 0.34), (0.72 - thick, -0.03), (0.72 - thick, 0.05)):
            verts.append((x * r, y, z * r))
    faces = [(5 * i + k, 5 * i + 5 + k, 5 * i + 5 + (k + 1) % 5, 5 * i + (k + 1) % 5) for i in range(n - 1) for k in range(5)]
    m = fabric.Mix("silver")
    dull = m.ramp(m.noise(5, 4), 0.3, 0.8)
    silver = m.done(m.blend(dull, (0.82, 0.88, 1.0), (0.6, 0.66, 0.78)), m.math("ADD", 0.2, m.math("MULTIPLY", dull, 0.12)), 1.0)
    made = finish(mesh_object("moon", verts, faces), silver, 0)
    made.data.shade_smooth()
    made.data.set_sharp_from_angle(angle=math.radians(20))
    put([made], turn=(0, -24, 0))
    return dict(turn=-16, pitch=10)


def rain(w):
    """A heavy cloud and the drops under it."""
    grey = rough("cloud", (0.36, 0.42, 0.5), (0.16, 0.2, 0.27), 2.4, 0.03)
    for x, z, r in ((-0.44, 0.3, 0.25), (-0.16, 0.48, 0.34), (0.2, 0.42, 0.29), (0.47, 0.28, 0.23), (0, 0.24, 0.3), (-0.26, 0.22, 0.22), (0.26, 0.2, 0.22)):
        ball((x, 0.1 * math.sin(x * 9), z), r, grey, 40)
    water = fabric.plain("water", (0.05, 0.42, 0.85), 0.06)
    drop = [(0, -0.13), (0.055, -0.115), (0.085, -0.07), (0.08, -0.02), (0.045, 0.07), (0.014, 0.16), (0, 0.2)]
    for x, z in ((-0.4, -0.2), (-0.12, -0.36), (0.16, -0.18), (0.42, -0.36), (-0.3, -0.62), (0.06, -0.7)):
        put([turned("drop", drop, water)], (x, -0.1, z), (0, 14, 0), 1.25)
    return dict(turn=-10, pitch=8)


def sandstorm(w):
    """A column of whirling sand that widens towards the sky."""
    sand = rough("sand", (0.86, 0.52, 0.2), (0.5, 0.26, 0.08), 9, 0.02)
    path, thick = [], []
    for t in np.linspace(0, 1, 220):
        a = t * math.tau * 5.2
        out = 0.05 + 0.62 * t ** 1.35
        path.append((math.cos(a) * out + 0.16 * math.sin(t * 4.2), math.sin(a) * out, -0.75 + 1.4 * t))
        thick.append(max(0.012, (0.045 + 0.075 * t) * min(1, (1 - t) * 9)))
    finish(gear.sweep("whirl", path, thick, 14), sand, 0)
    for k in range(14):
        a = k * 2.4
        ball((math.cos(a) * (0.24 + 0.02 * k), math.sin(a) * 0.3, -0.78 + 0.03 * (k % 4)), 0.045 + 0.012 * (k % 3), sand, 14)
    return dict(turn=-10, pitch=14)


def drought(w):
    """The sun over ground that has come apart."""
    gold = gilt(0.05)
    ball((0, 0, 0.42), 0.34, gold, 48)
    for k in range(12):
        a = math.tau * k / 12
        long = 0.72 if k % 2 == 0 else 0.6
        side = (math.cos(a + math.pi / 2) * 0.075, math.sin(a + math.pi / 2) * 0.075)
        foot = (math.cos(a) * 0.42, math.sin(a) * 0.42)
        slab("ray", [(foot[0] - side[0], foot[1] - side[1] + 0.42), (foot[0] + side[0], foot[1] + side[1] + 0.42), (math.cos(a) * long, math.sin(a) * long + 0.42)], 0.07, gold, 0.012)
    clay = rough("clay", (0.5, 0.27, 0.12), (0.3, 0.15, 0.06), 6, 0.03)
    # Plates of mud with wide gaps between them, curled up a little on their own.
    plates = [[(-0.95, -0.2), (-0.62, -0.46), (-0.38, -0.3), (-0.46, 0.02), (-0.8, 0.1)], [(-0.3, -0.34), (0.02, -0.5), (0.26, -0.32), (0.16, -0.02), (-0.34, -0.0)],
              [(0.34, -0.36), (0.66, -0.44), (0.96, -0.16), (0.78, 0.1), (0.26, 0.02)], [(-0.74, 0.18), (-0.42, 0.1), (-0.1, 0.1), (-0.16, 0.42), (-0.52, 0.46)], [(-0.02, 0.1), (0.2, 0.08), (0.7, 0.2), (0.5, 0.46), (-0.08, 0.42)]]
    for i, plate in enumerate(plates):
        put([slab("plate", plate, 0.13, clay, 0.03)], (0, 0, -0.5 + 0.03 * (i % 2)), (-90 + 5 * (i % 3) - 5, 4 * (i % 3) - 4, 0))
    return dict(turn=-8, pitch=18)


ENTRIES = {made.__name__: made for made in (hourglass, campaign, online, maps, load, save, settings, credits, controls, restart, surrender, crown, trophy, eye, history, graphics, sound, accessibility, bag, heart, stamina, chat, alliance, sun, moon, rain, sandstorm, drought)}


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*", default=list(ENTRIES))
    options.add_argument("--samples", type=int, default=96)
    options.add_argument("--size", type=int, default=96)
    args = options.parse_args()
    for name in args.names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        picture(args.out / f"{name}.webp", args.size, args.samples, exposure=-0.15, **ENTRIES[name](roster.Wardrobe()))
        print("##", name, flush=True)
