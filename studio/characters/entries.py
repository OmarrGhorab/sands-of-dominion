"""The pictures on the buttons of the main menu, where no building and no good says what the button does.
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
from things import arc, block, coins, gilt, parchment, put, turned

OAK = (0.26, 0.13, 0.05)


def resume(w):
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


def load(w):
    """The chest where past games are kept, and it is not empty."""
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
    put(put(top, (0, -deep / 2, 0)), (0, deep / 2, high + 0.02), (-98, 0, 0))
    for x, y, count in ((-0.36, -0.16, 5), (0.0, -0.18, 6), (0.36, -0.14, 5), (-0.2, 0.12, 6), (0.2, 0.12, 7)):
        put(coins(metal, 0, 0, count), (x, y, 0.27))
    put(coins(metal, 0, 0, 1), (0.16, -0.24, 0.5), (34, 12, 0))
    put(coins(metal, 0, 0, 1), (-0.24, -0.22, 0.5), (26, -20, 0))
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


ENTRIES = {made.__name__: made for made in (resume, campaign, online, maps, load, settings, credits)}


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
