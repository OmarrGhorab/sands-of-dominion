"""What people wear on their heads."""
import math

import bpy
import numpy as np
from mathutils import Matrix
from scipy.interpolate import PchipInterpolator

from cloth import (attribute, cut, drape, dressed, finish, folds, inflate, new_object, outside, piece, piping, relax,
                   rigid, smoothstep, weave, wrap)
from people import active, coordinates


def mesh_object(name, verts, faces):
    made = new_object(name, verts, faces)
    made.data.validate()
    active(made)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return made


def skull(frame):
    """Centre at brow height, half-axes of the head, and its top."""
    top = frame.top
    band = frame.skin[np.abs(frame.skin[:, 2] - (top - 0.07)) < 0.012]
    low, high = band.min(0), band.max(0)
    return np.array([0, (low[1] + high[1]) / 2, top - 0.105]), (high[0] - low[0]) / 2, (high[1] - low[1]) / 2, top


def lathe(profile, centre, rx, ry, around=64, shape=None):
    """Turns (radius share, height) points around the head's oval."""
    verts, faces = [], []
    for r, z in profile:
        for j in range(around):
            a = 2 * math.pi * j / around
            k = r * (shape(a, z) if shape else 1)
            verts.append((centre[0] + math.sin(a) * rx * k, centre[1] - math.cos(a) * ry * k, z))
    for i in range(len(profile) - 1):
        for j in range(around):
            k = (j + 1) % around
            faces.append((i * around + j, i * around + k, (i + 1) * around + k, (i + 1) * around + j))
    return verts, faces


def ball(at, radius, material, segments=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=max(5, segments // 2), radius=radius, location=tuple(map(float, at)))
    bpy.ops.object.transform_apply()
    return finish(bpy.context.object, material, 0)


def band(frame, metal, z, wide=0.032, out=1.045, rivets=16):
    c, rx, ry, _ = skull(frame)
    rx, ry = rx + 0.016, ry + 0.016
    h = wide / 2
    verts, faces = lathe([(1.0, z - h), (out, z - h * 0.8), (out, z + h * 0.8), (1.0, z + h)], c, rx, ry)
    made = [finish(mesh_object("band", verts, faces), metal, 0.002)]
    for j in range(rivets):
        a = 2 * math.pi * (j + 0.5) / rivets
        made.append(ball((c[0] + math.sin(a) * rx * (out + 0.005), c[1] - math.cos(a) * ry * (out + 0.005), z), 0.0042, metal, 8))
    return made


def helmet(frame, metal, trim=None, tall=0.085, nasal=True, spike=True, ribs=0, cheeks=False, plume=None, curtain=None, layers=()):
    """A pointed helmet as worn from Cairo to Kiev: brow band, guard over the nose, perhaps cheek plates, a mail curtain
    and a plume."""
    c, rx, ry, top = skull(frame)
    rim, crown = c[2] + 0.022, top + 0.022
    wide, deep = rx + 0.016, ry + 0.016
    profile = [(1.0, rim - 0.012), (1.0, rim + 0.012)]
    for t in np.linspace(0, 1, 22)[1:]:
        bow = math.cos(t * math.pi / 2) ** 0.62
        profile.append((max(bow * (1 - 0.1 * t), 0.02), rim + 0.012 + (crown - rim) * math.sin(t * math.pi / 2) + tall * t ** 3.2))
    flute = (lambda a, z: 1 + 0.022 * abs(math.cos(a * ribs / 2)) ** 2.5 * smoothstep(rim + 0.01, rim + 0.04, z)) if ribs else None
    verts, faces = lathe(profile, c, wide, deep, 96 if ribs else 64, flute)
    made = [finish(mesh_object("helmet", verts, faces), metal, 0.003), *band(frame, trim or metal, rim)]
    tip = np.array([c[0], c[1], profile[-1][1]])
    if nasal:
        y, w = c[1] - deep * 1.045, 0.0085
        rows = [(0.055, 0.0, 0.8), (0.03, -0.001, 1), (0.0, -0.006, 1), (-0.03, -0.016, 1), (-0.055, -0.019, 1.25), (-0.068, -0.0185, 1.7), (-0.074, -0.018, 1.1)]
        verts = [(s * w * k, y + d - (0.003 if s == 0 else 0), rim + z) for z, d, k in rows for s in (-1, 0, 1)]
        faces = [(i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3) for i in range(len(rows) - 1) for j in range(2)]
        made.append(finish(mesh_object("nasal", verts, faces), trim or metal, 0.003))
    if cheeks:
        for s in (-1, 1):
            verts, rows, cols = [], 9, 7
            for i in range(rows):
                t = i / (rows - 1)
                for j in range(cols):
                    u = j / (cols - 1) - 0.5
                    a = s * (math.radians(78) + u * math.radians(58) * (1 - 0.45 * t ** 2))
                    r = 1.03 - 0.1 * t ** 1.5
                    verts.append((c[0] + math.sin(a) * wide * r, c[1] - math.cos(a) * deep * r - 0.012 * t, rim - 0.016 - 0.1 * t))
            plate = mesh_object("cheek", verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
            made += [piping(plate, trim or metal, 0.0025), finish(plate, metal, 0.002)]
    if spike:
        bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=0.007, radius2=0.0014, depth=0.055, location=tuple(map(float, tip + [0, 0, 0.018])))
        bpy.ops.object.transform_apply()
        made += [finish(bpy.context.object, trim or metal, 0), ball(tip + [0, 0, 0.002], 0.011, trim or metal)]
    if plume:
        made.append(hair_plume(tip + [0, 0, 0.045], plume))
    for m in made:
        rigid(m, frame, "head")
    if curtain:
        made += drape(frame, curtain, lambda a: (c[0] + math.sin(a) * wide * 1.0, c[1] - math.cos(a) * deep * 1.0, rim - 0.008), (52, 308), 0.27, "curtain", layers, slack=0.2, pleats=7, gap=0.006, taut=0.3)
    return made


def hair_plume(at, material, long=0.3, count=420, seed=5):
    """Dyed horsehair falling from the tip of a helmet."""
    rng = np.random.default_rng(seed)
    verts, faces = [], []
    for _ in range(count):
        a, reach = rng.uniform(0, 2 * math.pi), 0.075 * rng.uniform(0, 1) ** 0.5 + 0.01
        way, size = np.array([math.sin(a), -math.cos(a), 0]), rng.uniform(0.7, 1.05) * long
        side = np.array([way[1], -way[0], 0]) * 0.0014
        for i in range(8):
            t = i / 7
            p = at + way * reach * math.sin(min(1, t * 1.6) * math.pi / 2) + np.array([0, 0.03 * t, 0.05 * math.sin(min(1, t * 2.4) * math.pi) * (1 - t) - size * t ** 1.7])
            verts += [p - side * (1 - t * 0.7), p + side * (1 - t * 0.7)]
        base = len(verts) - 16
        faces += [(base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2) for i in range(7)]
    made = new_object("plume", verts, faces)
    attribute(made, "edge", np.full(len(verts), 2.0))
    return finish(made, material, 0)


def brimmed(frame, metal, brim=1.5, drop=0.02, tall=0.0, trim=None, name="kettle hat"):
    """An iron hat with a brim, or one of straw."""
    c, rx, ry, top = skull(frame)
    rim = c[2] + 0.035
    wide, deep = rx + 0.018, ry + 0.018
    profile = [(brim, rim - drop - 0.006), (brim * 0.93, rim - drop + 0.002), (1.14, rim - 0.002), (1.03, rim + 0.012)]
    for t in np.linspace(0, 1, 12)[1:]:
        profile.append((max(math.cos(t * math.pi / 2) ** 0.6, 0.02), rim + 0.012 + (top + 0.022 + tall - rim) * math.sin(t * math.pi / 2)))
    verts, faces = lathe(profile, c, wide, deep)
    hat = mesh_object(name, verts, faces)
    made = [piping(hat, trim or metal, 0.0035), finish(hat, metal, 0.0025)]
    weave(hat, np.arctan2(coordinates(hat.data)[:, 0], -coordinates(hat.data)[:, 1]) * 0.12, coordinates(hat.data)[:, 2], np.full(len(hat.data.vertices), 0.24 * math.pi))
    attribute(hat, "edge", np.full(len(hat.data.vertices), 2.0))
    return [rigid(m, frame, "head") for m in made + band(frame, trim or metal, rim + 0.026, 0.02, 1.02, 10 if trim else 0)]


def mask(frame, metal, trim=None):
    """A face of steel under the brow band: hammered brows, nose and cheeks, with eye slits and breaths."""
    c, rx, ry, top = skull(frame)
    wide, deep, high = rx + 0.021, ry + 0.03, 0.145
    rows, cols = 110, 150
    t, a = (g.ravel() for g in np.meshgrid(np.linspace(0, 1, rows), (np.linspace(0, 1, cols) - 0.5) * math.radians(176), indexing="ij"))
    bump = lambda at, size, height, turn=0.0: height * np.exp(-((np.abs(a) - at[0]) / size[0]) ** 2 - ((t - at[1] - turn * (np.abs(a) - at[0])) / size[1]) ** 2)
    shape = bump((0, 0.42), (0.13, 0.2), 0.021) + bump((0, 0.58), (0.2, 0.05), 0.006) + bump((0.38, 0.13), (0.28, 0.035), 0.007, -0.08) + bump((0.62, 0.5), (0.22, 0.12), 0.006) + bump((0, 0.9), (0.3, 0.1), 0.007) - bump((0.36, 0.25), (0.26, 0.07), 0.006)
    r = 1.0 - 0.07 * t ** 2
    plate = mesh_object("mask", np.stack([c[0] + np.sin(a) * (wide * r + shape), c[1] - np.cos(a) * (deep * r + shape), c[2] + 0.012 - t * high], 1), [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    def solid(co):
        """Metres to the nearest hole."""
        side, down = np.abs(np.arctan2(co[:, 0] - c[0], -(co[:, 1] - c[1]))) * 0.1, c[2] + 0.012 - co[:, 2]
        almond = np.hypot((side - 0.038) / 2.9, down - 0.036 - (side - 0.038) * 0.06) - 0.0062
        breaths = [np.hypot(side - x, down - z) - 0.003 for x in (0.03, 0.042, 0.054) for z in (0.09, 0.101, 0.112)]
        return np.minimum.reduce([almond, *breaths])
    cut(plate, solid)
    return [rigid(m, frame, "head") for m in (piping(plate, trim or metal, 0.0016), finish(plate, metal, 0.002))]


def gem(at, stone, gold, size=1.0):
    """A polished stone in a gold setting, with beads around it. It faces ahead."""
    oval = ball((0, 0, 0), 0.0095 * size, stone, 20)
    oval.data.transform(Matrix.Translation(at) @ Matrix.Diagonal((1, 0.55, 1.35, 1)))
    plate = ball((0, 0, 0), 0.014 * size, gold, 20)
    plate.data.transform(Matrix.Translation(at + [0, 0.002, 0]) @ Matrix.Diagonal((1, 0.3, 1.3, 1)))
    return [oval, plate] + [ball(at + np.array([math.sin(a) * 0.0145, 0.002, math.cos(a) * 0.0188]) * size, 0.0026 * size, gold, 8) for a in np.linspace(0, 2 * math.pi, 16, endpoint=False)]


def circlet(frame, metal, z, rise, out=0.016, name="circlet"):
    """A band of metal around the head at height `z`. `rise(angle)` is how far it stands up in that direction, 0 is the
    front. Returns its parts and the place of its middle in front."""
    c, rx, ry, _ = skull(frame)
    around, verts = 288, []
    for j in range(around):
        a = 2 * math.pi * j / around
        high = rise((a + math.pi) % (2 * math.pi) - math.pi)
        for r, up in ((0.0, 0.0), (0.0026, 0.0), (0.0026, high), (0.0, high)):
            verts.append((c[0] + math.sin(a) * (rx + out + r), c[1] - math.cos(a) * (ry + out + r), z + up))
    faces = [(j * 4 + i, (j + 1) % around * 4 + i, (j + 1) % around * 4 + (i + 1) % 4, j * 4 + (i + 1) % 4) for j in range(around) for i in range(4)]
    return [rigid(finish(mesh_object(name, verts, faces), metal, 0, smooth=False), frame, "head")], np.array([c[0], c[1] - ry - out - 0.004, z])


def turban(frame, material, wraps=9, fat=0.03, name="turban", seed=3, cap=None, tail=True, size=1.0, rise=0.0, jewel=None, feather=None):
    """A long cloth wound around the head: overlapping rolls, each at its own tilt, pressed flat and creased."""
    rng = np.random.default_rng(seed)
    c, rx, ry, top = skull(frame)
    around, ring = 150, 44
    verts, faces, us, vs = [], [], [], []
    for k in range(wraps):
        t = k / (wraps - 1)
        height = c[2] + 0.032 + rise + t * 0.08 * size
        side = 1 if k % 2 else -1
        tilt = side * (0.3 - 0.16 * t) * rng.uniform(0.8, 1.15)
        pitch = rng.uniform(-0.06, 0.12)
        swell = (0.012 + 0.035 * math.sin(math.pi * min(1, t * 0.9 + 0.07))) * size
        close = 1 - 0.55 * float(smoothstep(0.7, 1.0, t))
        thick = fat * size * rng.uniform(0.85, 1.1)
        phase = rng.uniform(0, 6)
        base = len(verts)
        for j in range(around):
            a = 2 * math.pi * j / around
            r = np.array([math.sin(a) * (rx + swell) * close, -math.cos(a) * (ry + swell) * close])
            z = height + math.sin(a) * tilt * 0.085 - math.cos(a) * pitch * 0.085
            out = r / np.linalg.norm(r)
            folds = 0.11 + 0.05 * math.sin(a * 2.3 + phase * 3)
            pinch = 1 + 0.1 * math.sin(a * 2 + phase) + 0.04 * math.sin(a * 5 + phase * 2)
            for i in range(ring):
                b = 2 * math.pi * i / ring
                # Creases follow the roll and wander slowly across it.
                crease = 1 + 0.1 * abs(math.sin(b * 2.5 + a * 0.8 + phase)) + folds * (abs(math.sin(b * 5.5 - a * 1.3 + phase + 0.5 * math.sin(a * 3))) - 0.4) + 0.6 * folds * abs(math.sin(b * 8.5 + a * 1.7 - phase))
                verts.append((c[0] + r[0] + out[0] * math.cos(b) * thick * 0.5 * crease, c[1] + r[1] + out[1] * math.cos(b) * thick * 0.5 * crease, z + math.sin(b) * thick * 0.95 * pinch * crease))
                us.append(a * 0.1); vs.append(b * 0.02)
        faces += [(base + j * ring + i, base + ((j + 1) % around) * ring + i, base + ((j + 1) % around) * ring + (i + 1) % ring, base + j * ring + (i + 1) % ring) for j in range(around) for i in range(ring)]
    rolls = mesh_object(name, verts, faces)
    weave(rolls, np.array(us), np.array(vs), np.full(len(us), 0.2 * math.pi))
    attribute(rolls, "edge", np.full(len(us), 2.0))
    dome, rings = lathe([(1.0, c[2] + 0.02), (1.0, c[2] + 0.05), (0.92, top), (0.7, top + 0.025), (0.4, top + 0.036), (0.05, top + 0.04)], c, rx + 0.008, ry + 0.008)
    crown = mesh_object("cap", dome, rings)
    attribute(crown, "edge", np.full(len(dome), 2.0))
    made = [finish(rolls, material, 0), finish(crown, cap or material, 0.002)]
    if tail:
        made.append(streamer(material, (0.03, c[1] + ry + 0.035, c[2] + 0.03), 0.34, 0.075))
    places = np.array(verts)
    front = np.array([0.0, 0.0, c[2] + rise + 0.06 * size + 0.02])
    front[1] = places[(np.abs(places[:, 0]) < 0.02) & (np.abs(places[:, 2] - front[2]) < 0.02)][:, 1].min()
    if jewel:
        made += gem(front, *jewel)
    if feather:
        rows, blade, webs = 22, [], []
        for i in range(rows):
            t = i / (rows - 1)
            p = front + [0.01 * t, 0.045 * t ** 2, 0.02 + 0.2 * t]
            w = 0.021 * math.sin(math.pi * min(1, t * 0.92 + 0.08)) ** 0.7 * (1 + 0.16 * (i % 2))
            blade += [p - [w, -0.004, -0.01], p, p + [w, 0.004, 0.01]]
        webs = [(i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3) for i in range(rows - 1) for j in range(2)]
        made.append(finish(mesh_object("aigrette", blade, webs), feather, 0.0008))
    return [rigid(m, frame, "head") for m in made]


def streamer(material, at, long, wide, name="tail"):
    rows, cols = 26, 9
    verts = [(at[0] + (j / (cols - 1) - 0.5) * wide * (0.6 + 0.5 * i / rows), at[1] + 0.02 * math.sin(i * 0.28) + 0.008 * math.sin(j * 1.9 + i * 0.1) + 0.03 * i / rows, at[2] - i / rows * long) for i in range(rows) for j in range(cols)]
    made = mesh_object(name, verts, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    attribute(made, "edge", np.repeat((1 - np.linspace(0, 1, rows)) * long / 0.04, cols))
    weave(made, np.tile(np.linspace(0, wide, cols), rows), np.repeat(-np.linspace(0, long, rows), cols))
    return finish(made, material, 0.002)


def headcloth(frame, material, cord, layers=(), open_=58, sides=0.42, back=0.5, seed=1, trim=0.03, name="headcloth", fillet=False):
    """The desert headcloth: smooth over the crown, held by two cords or by a folded `fillet`, falling beside the face
    and over the shoulders."""
    c, rx, ry, top = skull(frame)
    wide, deep, line = rx + 0.013, ry + 0.013, top - 0.07
    def fine(a, z):
        return 1 + 0.012 * abs(math.sin(a * 7 + seed)) * float(smoothstep(top + 0.005, line, z)) + 0.008 * abs(math.sin(a * 13 + 2))
    profile = [(1.0, line - 0.002), (1.0, line + 0.02), (0.95, line + 0.045), (0.82, top + 0.0), (0.6, top + 0.014), (0.3, top + 0.022), (0.02, top + 0.024)]
    steps = np.linspace(0, len(profile) - 1, 26)
    dome, rings = lathe(PchipInterpolator(range(len(profile)), profile)(steps), c, wide, deep, 120, fine)
    crown = mesh_object("crown", dome, rings)
    attribute(crown, "edge", np.full(len(dome), 2.0))
    weave(crown, np.array([math.atan2(v[0], -(v[1] - c[1])) * 0.1 for v in dome]), np.array([v[2] for v in dome]), np.full(len(dome), 0.2 * math.pi))
    made = [rigid(finish(crown, material, 0.002), frame, "head")]
    def length(a):
        away = abs((math.degrees(a) + 180) % 360 - 180)
        fall = float(smoothstep(open_ - 16, open_ + 16, away))
        rear = float(smoothstep(95, 150, away))
        return 0.014 + fall * (sides + (back - sides) * rear - 0.014)
    made += drape(frame, material, lambda a: (c[0] + math.sin(a) * wide, c[1] - math.cos(a) * deep, line), (-180, 180), length, name, layers, slack=0.8, pleats=13, seed=seed, trim=trim, gap=0.007, taut=0.08, free=line - 0.01, sheet=2.2)
    for lift, high, thick, around in ((0.002, 0.016, 0.005, 20),) if fillet else ((0.002, 0.0088, 0.0088, 8), (0.0185, 0.0088, 0.0088, 8)):
        verts = []
        for j in range(96):
            a = 2 * math.pi * j / 96
            p = np.array([c[0] + math.sin(a) * (wide + 0.009), c[1] - math.cos(a) * (deep + 0.009), line + lift + 0.006 * math.cos(a)])
            o = np.array([math.sin(a), -math.cos(a), 0])
            for i in range(around):
                b = 2 * math.pi * i / around
                size = 1 + (0.3 * abs(math.sin(b * 4.5 + a * 1.5)) - 0.15 if fillet else 0.1 * math.cos(b * 2 + a * 48))
                verts.append(p + o * math.cos(b) * thick * size + np.array([0, 0, 1]) * math.sin(b) * high * size)
        rings = [(j * around + i, ((j + 1) % 96) * around + i, ((j + 1) % 96) * around + (i + 1) % around, j * around + (i + 1) % around) for j in range(96) for i in range(around)]
        made.append(rigid(finish(mesh_object("cord", verts, rings), cord, 0), frame, "head"))
    return made


def coif(frame, material, name="coif", low=None, face=0.062, out=0.013, over=0.02, layers=(), edge=None, tall=1.3, chin=0.0, soft=False):
    """A hood of mail or cloth close around the face, down over the shoulders. `over` is the room for clothes below the
    neck, and `soft` cloth slumps into folds at the throat, where mail hangs smooth."""
    made = piece(frame, name, "body", 1)
    c, rx, ry, top = skull(frame)
    low = low or frame.shoulder - 0.03
    middle = top - 0.135 + chin
    def field(co):
        opening = np.where(co[:, 1] < c[1] - 0.005, np.hypot(co[:, 0] / face, (co[:, 2] - middle) / (face * tall)) - 1, 1.0) * 0.06
        return np.minimum.reduce([co[:, 2] - low, opening, 0.24 - np.abs(co[:, 0])])
    # Smooth first: ears and chin would show through.
    cut(made, lambda co: np.minimum(co[:, 2] - low + 0.08, 0.3 - np.abs(co[:, 0])))
    relax(made, 40)
    cut(made, field)
    inflate(made, lambda co: out + over * smoothstep(frame.neck + 0.06, frame.neck - 0.03, co[:, 2]))
    relax(made, 4)
    if layers:
        outside(made, layers, 0.008)
    co = coordinates(made.data)
    creases = folds(co, 2, 0.06, (0.6, 0.6, 1.0)) * smoothstep(frame.neck + 0.09, frame.neck + 0.03, co[:, 2]) * 0.008
    if soft:
        rim = smoothstep(0.0, 0.02, field(co)) * smoothstep(top - 0.075, top - 0.1, co[:, 2])
        throat = smoothstep(frame.neck - 0.01, frame.neck + 0.03, co[:, 2]) * smoothstep(frame.neck + 0.12, frame.neck + 0.06, co[:, 2])
        creases += rim * (folds(co, 7, 0.036, (0.35, 0.35, 1.5)) * (0.004 + 0.011 * throat) + folds(co, 9, 0.05, (1.0, 1.0, 0.5)) * 0.005 - 0.012 * throat)
    inflate(made, creases)
    attribute(made, "edge", np.full(len(co), 2.0))
    # Threads and rings run around the neck, also where the hood lies on the arms.
    away = co[:, :2] - c[:2]
    weave(made, np.arctan2(away[:, 0], -away[:, 1]) * 0.14, co[:, 2] - np.hypot(away[:, 0], away[:, 1]), np.full(len(co), 2 * math.pi * 0.14))
    return [dressed(piping(made, edge or material, 0.004), frame), finish(made, material, 0.003)]


def veil(frame, material, seed=2):
    """A cloth across nose and mouth, tucked in at the sides and loose at the throat."""
    made = piece(frame, "veil", "body", 1)
    c, rx, ry, top = skull(frame)
    cut(made, lambda co: np.minimum.reduce([top - 0.118 - 0.02 * smoothstep(0.03, 0.08, np.abs(co[:, 0])) - co[:, 2], co[:, 2] - frame.neck + 0.03, 0.14 - np.abs(co[:, 0])]))
    relax(made, 60)
    co = coordinates(made.data)
    inflate(made, 0.011 + folds(np.stack([co[:, 0], co[:, 1], co[:, 2] + np.abs(co[:, 0]) * 0.9], 1), seed, 0.045, (0.3, 0.5, 1.1)) * 0.007)
    attribute(made, "edge", np.full(len(co), 2.0))
    wrap(made, frame)
    return [dressed(piping(made, material, 0.003), frame), finish(made, material, 0.002)]
