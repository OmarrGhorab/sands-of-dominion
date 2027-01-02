"""The pictures of goods in lists, prices and notices, and of the few other things that are counted beside them.
Usage: python goods.py <out folder> [<name>...] [--samples 96] [--size 96]

They are shown smaller than anything else, often in a line of text, so each is one heap of few, stout things."""
import argparse
import math
import sys
from pathlib import Path

import bpy
import bmesh  # Comes with bpy.
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import gear
import roster
from cloth import finish
from headgear import ball, mesh_object
from orders import figure, picture, soldier
from things import ashlar, block, coins, gilt, hammer, pickaxe, put, saif, slab, turned


def mottled(name, light, dark, scale=6, deep=0.02, shine=0.6, metal=0.0):
    m = fabric.Mix(name)
    grain = m.noise(scale, 6)
    return m.done(m.blend(m.ramp(grain, 0.35, 0.65), dark, light), shine, metal, m.bump(grain, 0.5, deep))


def gold(w):
    metal = gilt()
    return dict(turn=-8, pitch=30), [*coins(metal, -0.16, 0.14, 7), *coins(metal, 0.2, 0.1, 4), *coins(metal, 0.02, -0.2, 2), *put(coins(metal, 0, 0, 1), (0.34, -0.2, 0.16), (64, 0, 24))]


def wood(w):
    bark = mottled("bark", (0.2, 0.11, 0.05), (0.07, 0.035, 0.016), 14, 0.05, 0.95)
    m = fabric.Mix("rings")
    ring = m.node("ShaderNodeTexWave", Vector=m.place(), Scale=5.5, Distortion=1.2, Detail=2.0)
    ring.wave_type, ring.rings_direction = "RINGS", "Y"
    cut = m.done(m.blend(ring.outputs[1], (0.34, 0.17, 0.06), (0.62, 0.37, 0.16)), 0.8)
    made = []
    for x, z, long in ((-0.25, 0, 1.25), (0.25, 0, 1.15), (0, 0.42, 1.2)):
        log = [finish(gear.sweep("log", [(0, y * long / 2, 0) for y in (-1, -0.5, 0, 0.5, 1)], [0.235, 0.24, 0.245, 0.24, 0.235], 26), bark, 0),
               finish(gear.sweep("end", [(0, -long / 2 - 0.012, 0), (0, -long / 2 + 0.02, 0)], [0.205, 0.205], 26), cut, 0, smooth=False)]
        made += put(log, (x, 0, z))
    return dict(turn=-38, pitch=22), made


def stone(w):
    wall = ashlar()
    return dict(turn=-34, pitch=24), [*put([block("a", (0.5, 0.44, 0.34), (0, 0, 0), wall, 0.03)], (-0.28, 0, 0)), *put([block("b", (0.5, 0.44, 0.34), (0, 0, 0), wall, 0.03)], (0.27, -0.03, 0), (0, 0, 6)),
                                      *put([block("c", (0.5, 0.42, 0.32), (0, 0, 0), wall, 0.03)], (-0.02, 0, 0.34), (0, 0, -14))]


def iron(w):
    metal = fabric.steel("iron", (0.3, 0.31, 0.34), 0.3, 0.15, 0.2)
    def bar(at, turn):
        foot, top = (0.15, 0.5), (0.1, 0.45)
        ob = mesh_object("bar", [(i * s[0], j * s[1], z) for s, z in ((foot, 0), (top, 0.2)) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(3, 2, 1, 0), (4, 5, 6, 7), *((i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4))])
        edge = ob.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments = 0.022, 3
        return put([finish(ob, metal, 0, smooth=False)], at, (0, 0, turn))
    return dict(turn=-36, pitch=28), [*bar((-0.33, 0, 0), 0), *bar((0, 0, 0), 0), *bar((0.33, 0, 0), 0), *bar((0, -0.15, 0.2), 90), *bar((0, 0.18, 0.2), 90)]


def water(w):
    clay = mottled("clay", (0.5, 0.22, 0.09), (0.34, 0.13, 0.05), 5, 0.02, 0.7)
    wet = fabric.plain("wet", (0.005, 0.16, 0.24), 0.05)
    bowl = [turned("bowl", [(0, 0), (0.2, 0), (0.24, 0.03), (0.42, 0.2), (0.5, 0.4), (0.53, 0.44), (0.5, 0.46), (0.45, 0.42), (0.4, 0.3)], clay), turned("water", [(0, 0.385), (0.46, 0.385)], wet)]
    jar = [turned("jar", [(0, 0), (0.13, 0), (0.17, 0.05), (0.32, 0.3), (0.35, 0.5), (0.27, 0.72), (0.14, 0.84), (0.13, 0.94), (0.19, 1.02), (0.17, 1.03), (0.1, 0.94)], clay),
           *(finish(gear.sweep("ear", [(s * 0.14, 0, 0.92), (s * 0.3, 0, 0.94), (s * 0.35, 0, 0.8), (s * 0.28, 0, 0.66)], [0.03] * 4, 10), clay, 0) for s in (-1, 1))]
    return dict(turn=-10, pitch=26), [*put(jar, (-0.28, 0.35, 0)), *put(bowl, (0.16, -0.2, 0))]


def wheat(w):
    straw, grain, rng = mottled("straw", (0.72, 0.45, 0.11), (0.45, 0.25, 0.045), 20, 0.01), mottled("grain", (0.85, 0.5, 0.1), (0.5, 0.25, 0.03), 26, 0.02), np.random.default_rng(6)
    made = []
    for k in range(46):
        a, r = k * 2.4, math.sqrt((k + 0.5) / 46)
        x, y = math.cos(a) * r, math.sin(a) * r * 0.7
        tall = 1.12 - 0.16 * r + rng.uniform(-0.05, 0.05)
        way = [(x * 0.26, y * 0.26, 0), (x * 0.11, y * 0.11, 0.42), (x * 0.3, y * 0.3, 0.8), (x * 0.52, y * 0.52, tall)]
        made.append(finish(gear.sweep("stalk", way, [0.016] * 4, 5), straw, 0))
        tip, up = np.array(way[-1]), np.array(way[-1]) - way[-2]
        up /= np.linalg.norm(up)
        made.append(finish(gear.sweep("ear", [tip - up * 0.05, tip, tip + up * 0.1, tip + up * 0.2, tip + up * 0.3], [0.02, 0.05, 0.056, 0.045, 0.008], 7), grain, 0))
    made.append(finish(gear.sweep("tie", [(math.sin(a) * 0.14, -math.cos(a) * 0.105, 0.42) for a in np.linspace(0, 2 * math.pi, 33)], [0.036] * 33, 8), w.team_cord, 0))
    return dict(turn=-8, pitch=10), made


def flour(w):
    sack = turned("sack", [(0, 0), (0.3, 0), (0.42, 0.07), (0.46, 0.25), (0.43, 0.48), (0.37, 0.66), (0.42, 0.74), (0.47, 0.73), (0.48, 0.66), (0.44, 0.62)], mottled("sackcloth", (0.42, 0.27, 0.13), (0.28, 0.165, 0.07), 30, 0.02, 0.95), 0.9)
    heap = turned("flour", [(0.4, 0.66), (0.34, 0.76), (0.2, 0.88), (0.07, 0.93), (0, 0.935)], mottled("flour", (0.9, 0.84, 0.74), (0.78, 0.7, 0.58), 9, 0.05, 1), 0.9)
    for v in sack.data.vertices:
        a = math.atan2(v.co.x, -v.co.y)
        v.co.xy *= 1 + 0.035 * math.sin(a * 5 + v.co.z * 4) + 0.02 * math.cos(a * 11)
    return dict(turn=-8, pitch=22), [sack, heap]


def bread(w):
    m = fabric.Mix("crust")
    top = m.tree.nodes.new("ShaderNodeSeparateXYZ")
    m.tree.links.new(m.place(), top.inputs[0])
    baked = m.blend(m.ramp(m.math("ADD", top.outputs[2], m.math("MULTIPLY", m.noise(7), 0.25)), 0.12, 0.42), (0.72, 0.42, 0.15), (0.34, 0.115, 0.022))
    crust, crumb = m.done(baked, 0.55, 0.0, m.bump(m.noise(18, 6), 0.5, 0.02)), mottled("crumb", (0.86, 0.68, 0.4), (0.7, 0.48, 0.22), 25, 0.02, 0.9)
    def loaf(size):
        made = [turned("loaf", [(0, 0), (0.36, 0), (0.46, 0.05), (0.5, 0.13), (0.46, 0.22), (0.34, 0.31), (0.18, 0.36), (0, 0.375)], crust)]
        for k in (-1, 0, 1):
            made.append(finish(gear.sweep("cut", [(x, k * 0.19 + x * 0.1, 0.375 - 0.62 * (x * x + (k * 0.19) ** 2) - 0.012) for x in np.linspace(-0.3, 0.3, 9) * (1 if k == 0 else 0.8)], [0.004, 0.022, 0.032, 0.036, 0.038, 0.036, 0.032, 0.022, 0.004], 8), crumb, 0))
        return put(made, scale=size)
    return dict(turn=-16, pitch=30), [*put(loaf(1), (-0.16, 0.18, 0)), *put(loaf(0.9), (0.24, -0.28, 0.05), (16, 6, 30))]


def meat(w):
    flesh = mottled("meat", (0.5, 0.13, 0.055), (0.24, 0.045, 0.02), 5, 0.03, 0.32)
    bone = mottled("bone", (0.85, 0.76, 0.6), (0.68, 0.55, 0.38), 8, 0.01, 0.5)
    ham = finish(gear.sweep("ham", [(x, 0, 0.04 * math.sin(x * 3)) for x in np.linspace(-0.56, 0.5, 15)], [0.03, 0.2, 0.29, 0.335, 0.35, 0.345, 0.325, 0.295, 0.26, 0.22, 0.185, 0.15, 0.12, 0.1, 0.05], 30), flesh, 0)
    made = [ham, finish(gear.sweep("shank", [(0.42, 0, 0.03), (0.66, 0, 0.05), (0.84, 0, 0.07)], [0.06, 0.052, 0.06], 14), bone, 0), ball((0.87, 0, 0.13), 0.085, bone, 18), ball((0.9, 0, 0.02), 0.08, bone, 18)]
    return dict(turn=-14, pitch=16), put(made, (0, 0, 0), (0, -34, 0))


def fruit(w):
    leaf = mottled("leaf", (0.14, 0.26, 0.03), (0.05, 0.12, 0.012), 8, 0.02, 0.45)
    orange, red = mottled("orange", (0.9, 0.3, 0.02), (0.78, 0.2, 0.01), 40, 0.012, 0.38), mottled("pomegranate", (0.5, 0.03, 0.022), (0.3, 0.012, 0.015), 4, 0.01, 0.28)
    made = [ball((-0.32, 0.05, 0.3), 0.3, orange, 40), ball((0.02, 0.36, 0.28), 0.28, orange, 40)]
    made += [ball((0.24, -0.08, 0.33), 0.33, red, 40), finish(gear.sweep("crown", [(0.24, -0.08, 0.6), (0.25, -0.1, 0.72), (0.26, -0.12, 0.79)], [0.07, 0.06, 0.1], 7), red, 0)]
    for at, turn in (((-0.3, 0.06, 0.6), (25, -42, 20)), ((-0.3, 0.06, 0.6), (10, 30, -30))):
        made += put([slab("leaf", [(0, 0), (-0.09, 0.1), (-0.1, 0.22), (0, 0.42), (0.1, 0.22), (0.09, 0.1)], 0.015, leaf, 0.006)], at, turn)
    return dict(turn=-8, pitch=18), made


def fish(w):
    m = fabric.Mix("scales")
    place = m.tree.nodes.new("ShaderNodeSeparateXYZ")
    m.tree.links.new(m.place(), place.inputs[0])
    cells = m.node("ShaderNodeTexVoronoi", Vector=m.place(), Scale=15.0)
    tone = m.blend(m.ramp(place.outputs[2], -0.1, 0.14), (0.72, 0.7, 0.64), (0.06, 0.17, 0.22))
    skin = m.done(m.blend(m.math("MULTIPLY", cells.outputs[0], 0.5), tone, (0.03, 0.05, 0.06)), 0.25, 0.35, m.bump(cells.outputs[0], 0.5, 0.02))
    fin, eye = mottled("fin", (0.1, 0.24, 0.28), (0.04, 0.11, 0.14), 12, 0.02, 0.4), fabric.plain("eye", (0.01, 0.01, 0.01), 0.05)
    body = finish(gear.sweep("body", [(x, 0, 0) for x in np.linspace(-0.72, 0.52, 17)], [0.015, 0.09, 0.15, 0.195, 0.225, 0.245, 0.255, 0.255, 0.245, 0.23, 0.205, 0.175, 0.145, 0.115, 0.09, 0.07, 0.06], 30), skin, 0)
    for v in body.data.vertices:
        v.co.y *= 0.5
    made = [body, slab("tail", [(0.46, 0.05), (0.84, 0.32), (0.76, 0), (0.84, -0.32), (0.46, -0.05)], 0.03, fin, 0.01), slab("back", [(-0.28, 0.2), (-0.1, 0.42), (0.24, 0.24), (0.24, 0.12)], 0.025, fin, 0.01),
            slab("belly", [(-0.02, -0.2), (0.14, -0.38), (0.2, -0.16)], 0.025, fin, 0.01), *(ball((-0.53, s * 0.075, 0.05), 0.035, eye, 14) for s in (-1, 1)),
            *put([slab("side", [(0, 0.03), (0.22, 0.09), (0.24, -0.07), (0, -0.05)], 0.02, fin, 0.008)], (-0.3, -0.13, -0.04), (0, 20, -14))]
    return dict(turn=-16, pitch=14), put(made, turn=(0, -24, 0))


def cheese(w):
    rind, inside = mottled("rind", (0.72, 0.36, 0.06), (0.52, 0.22, 0.03), 7, 0.02, 0.45), mottled("cheese", (0.92, 0.66, 0.2), (0.82, 0.52, 0.12), 6, 0.02, 0.6)
    hole = mottled("hole", (0.55, 0.3, 0.06), (0.45, 0.22, 0.04), 6)
    begin, end, high, r = math.radians(-20), math.radians(285), 0.4, 0.56
    def piece(begin, end, n=40):
        ring = [(math.cos(a) * r, math.sin(a) * r) for a in np.linspace(begin, end, n)]
        verts = [(0, 0, 0), (0, 0, high)] + [(x, y, z) for x, y in ring for z in (0, high)]
        ob = mesh_object("cheese", verts, [(1, 3, 2, 0), (0, 2 * n, 2 * n + 1, 1), *((2 * i + 2, 2 * i + 4, 2 * i + 5, 2 * i + 3) for i in range(n - 1)), tuple(2 * i + 3 for i in range(-1, n)), tuple(2 * i + 2 for i in range(n - 1, -2, -1))])
        finish(ob, rind, 0, smooth=False)
        ob.data.materials.append(inside)
        for p in ob.data.polygons[:2]:
            p.material_index = 1
        edge = ob.modifiers.new("edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method, edge.angle_limit = 0.03, 3, "ANGLE", math.radians(40)
        return ob
    made = [piece(begin, end)]
    way = np.array([math.cos(begin), math.sin(begin)])
    for along, z, size in ((0.16, 0.26, 0.05), (0.34, 0.14, 0.062), (0.42, 0.29, 0.035)):
        made.append(ball((way[0] * along, way[1] * along, z), size, hole, 14))
    made += put([piece(math.radians(-88), math.radians(-32), 12)], (0.1, -0.34, 0), (0, 0, 10))
    return dict(turn=-6, pitch=32), made


def swords(w):
    return dict(turn=-8, pitch=4), [part for s in (-1, 1) for part in put(saif(w), (s * -0.42, 0.05 * s, -0.4), (0, 41, 0 if s > 0 else 180), 1.3)]


def spears(w):
    made = []
    for lean, y in ((-27, 0.06), (0, 0), (27, -0.06)):
        parts = [finish(gear.sweep("shaft", [(0, 0, -0.6), (0, 0, 0.5)], [0.042, 0.042], 14), w.pale, 0), finish(gear.sweep("socket", [(0, 0, 0.38), (0, 0, 0.47), (0, 0, 0.58)], [0.056, 0.056, 0.03], 14), w.brass, 0),
                 gear.blade("point", 0.48, 0.25, 0.03, 0, w.blade, start=0.5, point=0.74, fuller=False)]
        made += put(put(parts, turn=(0, 0, 90)), (0, y, 0), (0, lean, 0))
    made.append(finish(gear.sweep("tie", [(math.sin(a) * 0.1, -math.cos(a) * 0.13, 0) for a in np.linspace(0, 2 * math.pi, 33)], [0.035] * 33, 8), w.team_cord, 0))
    return dict(turn=-10, pitch=6), made


def bows(w):
    # Bent like a bow of horn: to the archer, and its tips away again.
    way = [(0.5 * abs(t) ** 1.7 - 0.26 * max(0, abs(t) - 0.68) / 0.32, 0, 0.78 * t * (1 - 0.06 * abs(t))) for t in np.linspace(-1, 1, 41)]
    made = [finish(gear.sweep("bow", way, [0.062 - 0.03 * abs(t) for t in np.linspace(-1, 1, 41)], 12), fabric.wood("horn", (0.34, 0.15, 0.05)), 0), finish(gear.sweep("grip", way[17:24], [0.072] * 7, 12), w.team_cord, 0),
            finish(gear.sweep("string", [way[1], way[-2]], [0.014, 0.014], 6), fabric.plain("string", (0.75, 0.66, 0.5), 0.7), 0)]
    shaft = [finish(gear.sweep("arrow", [(0, 0, -0.5), (0, 0, 0.5)], [0.03, 0.03], 10), w.pale, 0), gear.blade("head", 0.25, 0.19, 0.02, 0, w.blade, start=0.48, point=0.9, fuller=False)]
    shaft += [part for s in (-1, 1) for part in put([slab("feather", [(0, -0.48), (s * 0.11, -0.55), (s * 0.11, -0.28), (0, -0.2)][::s], 0.014, w.team_cord, 0.004)])]
    return dict(turn=-8, pitch=6), put([*made, *put(put(shaft[:2], turn=(0, 0, 90)) + shaft[2:], (0.12, -0.06, 0), (0, -90, 0))], turn=(0, 36, 0))


def crossbows(w):
    parts = [finish(gear.sweep("stock", [(0, 0.62, -0.07), (0, 0.36, -0.01), (0, 0, 0), (0, -0.5, 0.01)], [0.1, 0.075, 0.062, 0.058], 12, 0.85), w.pale, 0)]
    limb = lambda t: (0.62 * t, -0.46 + 0.2 * abs(t) ** 1.7, 0.05)
    parts += [finish(gear.sweep("limbs", [limb(t) for t in np.linspace(-1, 1, 31)], [0.05 - 0.024 * abs(t) for t in np.linspace(-1, 1, 31)], 10), w.blade, 0), finish(gear.sweep("string", [limb(-0.97), (0, 0.02, 0.08), limb(0.97)], [0.013] * 3, 6), fabric.plain("string", (0.75, 0.66, 0.5), 0.7), 0),
              finish(gear.sweep("stirrup", [(0.07, -0.48, 0.02), (0.1, -0.62, 0.02), (0, -0.7, 0.02), (-0.1, -0.62, 0.02), (-0.07, -0.48, 0.02)], [0.02] * 5, 8), w.steel, 0), block("binding", (0.15, 0.13, 0.15), (0, -0.46, -0.04), w.brass, 0.02),
              finish(gear.sweep("bolt", [(0, 0.02, 0.085), (0, -0.56, 0.085)], [0.02, 0.02], 10), w.dark, 0), finish(gear.sweep("tip", [(0, -0.54, 0.085), (0, -0.6, 0.085), (0, -0.76, 0.085)], [0.02, 0.045, 0.004], 4), w.blade, 0, smooth=False)]
    return dict(turn=34, pitch=52), parts


def shields(w):
    return dict(turn=-16, pitch=8), gear.shield("round", fabric.painted("round", roster.CRIMSON, roster.GOLD, 0.42, ring=(0.8, 0.97)), w.pale, w.brass, w.steel, 0.42)


def torso(material, trim):
    """A breast without arms: what armor looks like on its stand. Open at the neck, the arms and the waist."""
    rows = [(-0.52, 0.37, 0.25), (-0.4, 0.35, 0.235), (-0.22, 0.33, 0.225), (0.0, 0.37, 0.25), (0.2, 0.42, 0.27), (0.34, 0.43, 0.255), (0.44, 0.38, 0.21), (0.52, 0.27, 0.16), (0.56, 0.2, 0.135)]
    sides = 64
    ring = lambda z, x, y, out=0.0: [(math.copysign(abs(math.sin(a)) ** 0.85, math.sin(a)) * (x + out), -math.copysign(abs(math.cos(a)) ** 0.85, math.cos(a)) * (y + out), z) for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    verts = [v for row in rows for v in ring(*row)]
    shell = finish(mesh_object("torso", verts, [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for i in range(len(rows) - 1) for j in range(sides)]), material, 0.03)
    bands = []
    for row, thick in ((rows[0], 0.032), (rows[-1], 0.032)):
        line = ring(*row, 0.006)
        bands.append(finish(gear.sweep("band", [*line, line[0]], [thick] * (sides + 1), 10), trim, 0))
    return [shell, *bands]


def sleeve(material, trim, lames=3):
    """Plates over each shoulder, one over the other."""
    made = []
    for s in (-1, 1):
        for k in range(lames):
            out, down = 0.33 + 0.075 * k, 0.44 - 0.105 * k
            cap = [(s * (out + 0.13 * math.cos(a)), 0.21 * math.sin(a), down - 0.07 * math.sin(a) ** 2) for a in np.linspace(-1.5, 1.5, 21)]
            ob = mesh_object("lame", [(x, y, z + dz) if not dz else (x + s * 0.055, y * 1.06, z + dz) for dz in (0.06, -0.13) for x, y, z in cap], [(i, i + 1, i + 22, i + 21) for i in range(20)])
            made.append(finish(ob, material, 0.02))
            edge = [(x + s * 0.055, y * 1.06, z - 0.13) for x, y, z in cap]
            made.append(finish(gear.sweep("edge", edge, [0.016] * 21, 8), trim, 0))
    return made


def leather_armor(w):
    hide, dark = fabric.leather("hide", (0.27, 0.115, 0.04), 0.5, 0.1), fabric.leather("strap", (0.08, 0.035, 0.015), 0.5, 0.0)
    made = [*torso(hide, dark), *sleeve(hide, dark)]
    for k, z in enumerate((-0.34, -0.14)):
        x, y = 0.345, 0.238
        made.append(finish(gear.sweep("belt", [(math.sin(a) * (x + 0.03), -math.cos(a) * (y + 0.05), z) for a in np.linspace(0, 2 * math.pi, 49)], [0.04] * 49, 8, 0.8), dark, 0))
        made.append(block("buckle", (0.12, 0.05, 0.12), (0, -y - 0.08, z - 0.06), w.brass, 0.02))
    made += [ball((x, -0.245 + abs(x) * 0.18, z), 0.024, w.brass, 12) for z in (0.06, 0.24) for x in (-0.24, -0.12, 0, 0.12, 0.24)]
    made += [slab("tasset", [(-0.085, 0), (-0.085, -0.25), (0, -0.3), (0.085, -0.25), (0.085, 0)], 0.03, hide, 0.01) for _ in range(5)]
    for k, part in enumerate(made[-5:]):
        a = math.radians((k - 2) * 33)
        put([part], (math.sin(a) * 0.37, -math.cos(a) * 0.28, -0.52), (-8, 0, math.degrees(a)))
    return dict(turn=-20, pitch=10), made


def helmet(w, plate):
    made = [turned("helmet", [(0.2, 0.0), (0.21, 0.03), (0.215, 0.12), (0.19, 0.25), (0.13, 0.35), (0.055, 0.42), (0.02, 0.5), (0, 0.56)], plate), turned("brim", [(0.2, -0.02), (0.228, -0.02), (0.232, 0.05), (0.212, 0.05)], w.brass), slab("nose", [(-0.02, 0.06), (-0.035, -0.17), (0.035, -0.17), (0.02, 0.06)], 0.03, w.brass, 0.008)]
    put(made[2:], (0, -0.23, 0))
    return made


def metal_armor(w):
    plate = fabric.steel("plate", (0.55, 0.56, 0.59), 0.2, 0.06, 0.1)
    made = [*torso(plate, w.brass), *sleeve(plate, w.brass)]
    made += put([turned("mirror", [(0, 0), (0.19, 0), (0.2, 0.02), (0.185, 0.045), (0.15, 0.05), (0.13, 0.035), (0.1, 0.05), (0, 0.085)], gilt(0.05))], (0, -0.25, 0.12), (90, 0, 0))
    made += put(helmet(w, plate), (0, 0, 0.66))
    made.append(turned("mail", [(0.2, 0.68), (0.215, 0.6), (0.26, 0.54)], w.mail))
    return dict(turn=-20, pitch=8), made


def horses(w):
    soldier(figure("horse", "idle", 0.2), 0, 0, 0)
    return dict(turn=-58, pitch=8), []


def siege_parts(w):
    """A wheel of an engine, and the beams it will carry."""
    oak, rim = fabric.wood("oak", (0.3, 0.155, 0.06)), fabric.steel("tyre", (0.22, 0.22, 0.24), 0.35, 0.4)
    circle = lambda r, n=49: [(math.sin(a) * r, 0, math.cos(a) * r) for a in np.linspace(0, 2 * math.pi, n)]
    wheel = [finish(gear.sweep("felloe", circle(0.44), [0.075] * 49, 12), oak, 0), finish(gear.sweep("tyre", circle(0.515), [0.045] * 49, 8), rim, 0)]
    for k in range(8):
        a = math.pi * k / 4
        wheel.append(finish(gear.sweep("spoke", [(0, 0, 0), (math.sin(a) * 0.42, 0, math.cos(a) * 0.42)], [0.045, 0.036], 10), oak, 0))
    wheel += put([turned("hub", [(0, 0), (0.1, 0), (0.13, 0.03), (0.13, 0.2), (0.1, 0.24), (0, 0.24)], rim)], (0, 0.12, 0), (90, 0, 0))
    beams = [*put([block("beam", (1.5, 0.17, 0.17), (0, 0, 0), oak, 0.02)], (0.1, 0.3, -0.56), (0, 0, 8)), *put([block("beam", (1.35, 0.17, 0.17), (0, 0, 0), oak, 0.02)], (0.12, 0.3, -0.39), (0, 0, -7)),
             *put([block("beam", (0.17, 0.17, 1.3), (0, 0, -0.65), oak, 0.02), block("shoe", (0.2, 0.2, 0.14), (0, 0, 0.53), rim, 0.02)], (0.46, 0.16, 0.06), (0, 16, 0))]
    return dict(turn=-24, pitch=14), [*put(wheel, (-0.1, -0.12, -0.02), (-8, 0, 0)), *beams]


def food(w):
    return dict(turn=-12, pitch=24), [*put(bread(w)[1], (-0.1, -0.35, 0), scale=1.05), *put(fruit(w)[1], (0, 0.42, 0.05), scale=1.1)]


def population(w):
    """The people of the realm, from the chest up."""
    for name, x, y, turn, low in (("villager_b", -0.2, -0.16, -14, 1.24), ("villager", 0.13, 0.1, -20, 1.2)):
        body = figure(name, "idle", 0.2)
        cut = bmesh.new()
        cut.from_mesh(body)
        bmesh.ops.bisect_plane(cut, geom=[*cut.verts, *cut.edges, *cut.faces], plane_co=(0, 0, low), plane_no=(0, 0, 1), clear_inner=True)
        cut.to_mesh(body)
        cut.free()
        soldier(body, x, y, turn)
    return dict(turn=-8, pitch=6), []


def happiness(w):
    """A wreath, as it is given to a ruler who is loved."""
    metal, made = gilt(0.05), []
    for s in (-1, 1):
        way = [(s * math.sin(a) * 0.5, 0, -math.cos(a) * 0.5) for a in np.radians(np.linspace(6, 150, 25))]
        made.append(finish(gear.sweep("branch", way, [0.03 - 0.018 * k / 24 for k in range(25)], 8), metal, 0))
        for k in range(8):
            a = math.radians(22 + k * 17.5)
            for side, lean in ((1, 32), (-1, -32)):
                leaf = slab("leaf", [(0, 0), (-0.062, 0.1), (-0.05, 0.19), (0, 0.27), (0.05, 0.19), (0.062, 0.1)], 0.035, metal, 0.016)
                made += put([leaf], (s * math.sin(a) * 0.5, -0.02, -math.cos(a) * 0.5), (-10, s * (90 - math.degrees(a) + side * lean), 0))
    points = [(math.sin(k * math.pi / 5) * r, math.cos(k * math.pi / 5) * r) for k in range(10) for r in ((0.28, 0.125)[k % 2],)]
    made.append(slab("star", points, 0.09, metal, 0.02))
    return dict(turn=-14, pitch=6), made


def jobs(w):
    return dict(turn=-12, pitch=8), [*put(pickaxe(w), (0.3, 0.1, 0.42), (0, 38, 0), 1.0), *put(hammer(w), (-0.04, -0.12, 0), (0, -38, 0), 1.05)]


def casualties(w):
    """A sword in the ground beside a helmet, as soldiers mark a grave."""
    earth = turned("earth", [(0.52, 0), (0.44, 0.08), (0.28, 0.15), (0.1, 0.19), (0, 0.195)], mottled("earth", (0.3, 0.17, 0.08), (0.14, 0.075, 0.035), 9, 0.06, 1))
    return dict(turn=-14, pitch=12), [earth, *put(saif(w), (-0.12, 0.05, 1.12), (0, 176, 0), 1.25), *put(helmet(w, fabric.steel("plate", (0.55, 0.56, 0.59), 0.25, 0.1, 0.1)), (0.2, -0.2, 0.14), (-8, 16, 0), 1.0)]


GOODS = {made.__name__: made for made in (gold, wood, stone, iron, water, wheat, flour, bread, meat, fruit, fish, cheese, swords, spears, bows, crossbows, shields, leather_armor, metal_armor, horses, siege_parts,
                                          food, population, happiness, jobs, casualties)}


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*", default=list(GOODS))
    options.add_argument("--samples", type=int, default=96)
    options.add_argument("--size", type=int, default=96)
    args = options.parse_args()
    for name in args.names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        view, _ = GOODS[name](roster.Wardrobe())
        picture(args.out / f"{name}.webp", args.size, args.samples, exposure=-0.15, **view)
        print("##", name, flush=True)
