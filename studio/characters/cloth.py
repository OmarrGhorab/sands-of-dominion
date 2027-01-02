"""Clothes, shaped from the body underneath. What lies close gets computed folds: rounded ridges with sharp valleys, running
the way the cloth is pulled. What hangs is simulated, from fixed seeds, so that a garment looks the same each time."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, noise
from mathutils.bvhtree import BVHTree
from scipy import ndimage, sparse

import seat
from people import active, coordinates, group_weights, set_coordinates

AROUND = 216
CENTRE = np.array([0, -0.02])


def smoothstep(a, b, v):
    t = np.clip((np.asarray(v, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Frame:
    """Where things are on one body, in metres. The body looks along -Y."""

    def __init__(self, body, rig):
        self.body, self.rig, self.worn, self.seat = body, rig, [], None
        bone = lambda name, end="head_local": np.array(rig.matrix_world @ getattr(rig.data.bones[name], end))
        self.bone = bone
        self.hip = bone("thigh_l")[2]
        self.crotch = self.hip - 0.08
        self.waist = bone("spine_02")[2] - 0.01
        self.shoulder = bone("upperarm_l")[2]
        self.neck = bone("neck_01")[2]
        self.knee = bone("calf_l")[2]
        self.ankle = bone("foot_l")[2]
        co = coordinates(body.data)
        skin = group_weights(body, "body") > 0.5
        self.skin = co[skin]
        self.trunk = co[skin & (limb(body)[0] < 0.25)]
        self.top = self.skin[:, 2].max()

    def wear(self, garments):
        """What is put on next goes over these."""
        for ob in dict.fromkeys(garments):
            self.worn.append(ob)
            if self.seat and "skirt" in ob.name:
                # It lies over the saddle, and nothing is tied around it there.
                continue
            self.trunk = np.vstack([self.trunk, coordinates(ob.data)[limb(ob)[0] < 0.25]])
        return garments

    def hull(self, z, out=0.0, around=AROUND, evenness=4, band=0.025):
        """Smooth radius of the trunk per direction at a height, as a taut string around it would lie."""
        angles = np.linspace(0, 2 * math.pi, around, endpoint=False)
        way = np.stack([np.sin(angles), -np.cos(angles)], 1)
        band = self.trunk[np.abs(self.trunk[:, 2] - z) < band][:, :2] - CENTRE
        radius = (band @ way.T).max(0)
        for _ in range(evenness):
            radius = (np.roll(radius, 3) + radius + np.roll(radius, -3)) / 3
        return angles, way, radius + out


# ── Mesh tools ──

def piece(frame, name, group="helper-tights", levels=1):
    """Copies one helper surface of the base mesh, with its weights."""
    body = frame.body
    made = body.copy()
    made.data = body.data.copy()
    made.name = name
    bpy.context.scene.collection.objects.link(made)
    inside = group_weights(made, group) > 0.5
    bm = bmesh.new()
    bm.from_mesh(made.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not inside[v.index]], context="VERTS")
    bm.to_mesh(made.data)
    bm.free()
    if levels:
        finer(made, levels)
    return made


def finer(ob, levels=1):
    m = ob.modifiers.new("finer", "SUBSURF")
    m.levels = m.render_levels = levels
    active(ob)
    bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
    bpy.ops.object.modifier_apply(modifier=m.name)


def cut(ob, field):
    """Keeps the side where `field(coordinates)` is positive, along a clean line through the faces."""
    value = np.asarray(field(coordinates(ob.data)), float)
    # A border that passes very close to a vertex would leave slivers.
    value = np.where(np.abs(value) < 1e-5, 1e-5, value)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    sign = {v: value[v.index] for v in bm.verts}
    fresh = []
    for e in [e for e in bm.edges if sign[e.verts[0]] * sign[e.verts[1]] < 0]:
        a, b = e.verts
        _, new = bmesh.utils.edge_split(e, a, abs(sign[a]) / (abs(sign[a]) + abs(sign[b])))
        sign[new] = 0.0
        fresh.append(new)
    for f in {f for v in fresh for f in v.link_faces}:
        on = [v for v in f.verts if sign[v] == 0.0]
        if len(on) == 2 and not any(set(e.verts) == set(on) for e in f.edges):
            bmesh.utils.face_split(f, on[0], on[1])
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if sign.get(v, 0) < 0], context="VERTS")
    bm.to_mesh(ob.data)
    bm.free()


def links_of(mesh):
    edges = np.array([e.vertices for e in mesh.edges])
    return np.concatenate([edges, edges[:, ::-1]])


def border_edges(mesh):
    count = {}
    for p in mesh.polygons:
        for key in p.edge_keys:
            count[key] = count.get(key, 0) + 1
    return np.array([key for key, n in count.items() if n == 1], dtype=int).reshape(-1, 2)


def relax(ob, rounds, share=0.5):
    """Evens the surface out, which removes muscles and toes from under cloth. Borders slide along themselves only, or
    cuffs and hems would creep up."""
    co, links, single = coordinates(ob.data), links_of(ob.data), border_edges(ob.data)
    border = np.zeros(len(co), bool)
    border[single.ravel()] = True
    links = np.concatenate([links[~border[links[:, 0]]], single, single[:, ::-1]])
    count = np.bincount(links[:, 0], minlength=len(co))[:, None].clip(1)
    for _ in range(rounds):
        mean = np.stack([np.bincount(links[:, 0], co[links[:, 1], i], len(co)) for i in range(3)], 1) / count
        co = co + (mean - co) * share
    set_coordinates(ob.data, co)


def normals(ob):
    ob.data.update()
    return np.array([v.normal for v in ob.data.vertices])


def spread(ob, values, rounds, peak=False):
    """Averages a value, or vectors, with the neighbours; `peak` lets it only grow."""
    links = links_of(ob.data)
    count = np.bincount(links[:, 0], minlength=len(values)).clip(1)
    for _ in range(rounds):
        mean = np.stack([np.bincount(links[:, 0], c[links[:, 1]], len(values)) / count for c in np.atleast_2d(values.T)], -1).reshape(values.shape)
        values = np.maximum(values, mean) if peak else (values + mean) / 2
    return values


def inflate(ob, by, even=12):
    """`by` is metres, a list per vertex, or a function of the coordinates."""
    co = coordinates(ob.data)
    amount = by(co) if callable(by) else np.broadcast_to(by, len(co))
    out = spread(ob, normals(ob), even)
    out /= np.linalg.norm(out, axis=1)[:, None].clip(1e-6)
    set_coordinates(ob.data, co + out * amount[:, None])


def threads(mesh):
    """What holds a woven mesh together: edges, diagonals, and the pairs of neighbours opposite each other across a point."""
    edges = np.array([e.vertices for e in mesh.edges])
    slant, beside = [], {}
    for p in mesh.polygons:
        v = tuple(p.vertices)
        if len(v) == 4:
            slant += [(v[0], v[2]), (v[1], v[3])]
        for i, here in enumerate(v):
            beside.setdefault(here, []).append((v[i - 1], v[(i + 1) % len(v)]))
    across = []
    for near in beside.values():
        if len(near) == 4:
            for a in {u for pair in near for u in pair}:
                shared = {u for pair in near if a in pair for u in pair}
                other = {u for pair in near for u in pair} - shared
                across += [(a, b) for b in other if a < b and len(other) == 1]
    return edges, np.array(slant).reshape(-1, 2), np.array(across).reshape(-1, 2)


def settle(ob, skin, out, longer, pinned, gap=0.004, seed=1, seconds=0.35, slide=0.014):
    """Lets a close garment hang: it is cut `longer(way, point)` times the surface beneath, so it sags and wrinkles on its
    own. `skin` and `out` are where each point of the cloth lies on the body and which way is off it; the body holds it, so
    that it slides no further than `slide`."""
    at = coordinates(ob.data)
    rng = np.random.default_rng(seed)
    at = at + out * spread(ob, rng.normal(0, 0.02, len(at)), 2)[:, None].clip(-0.002, 0.008)
    rules = []
    for pairs, soft, shorter in zip(threads(ob.data), (0.0, 0.7, 0.55), (False, False, True)):
        a, b = pairs.T
        flat = skin[b] - skin[a]
        length = np.linalg.norm(flat, axis=1).clip(1e-6)
        rest = length * longer(flat / length[:, None], (skin[a] + skin[b]) / 2)
        m = len(pairs)
        net = sparse.csr_matrix((np.r_[np.ones(m), -np.ones(m)], (np.r_[a, b], np.r_[np.arange(m), np.arange(m)])), (len(at), m))
        rules.append((a, b, rest, net, 1 - soft, shorter))
    share = 1 / sum(np.asarray(abs(net).sum(1)).ravel() * hold for *_, net, hold, _ in rules).clip(1)[:, None]
    free, before, steps = (1 - pinned)[:, None], at.copy(), int(seconds * 60 * 10)
    dt = seconds / steps
    for _ in range(steps):
        move = (at - before) * (1 - 3 * dt)
        before = at.copy()
        at = at + (move + [0, 0, -9.81 * dt * dt]) * free
        for _ in range(3):
            push = 0
            for a, b, rest, net, hold, shorter in rules:
                way = at[b] - at[a]
                long = np.linalg.norm(way, axis=1).clip(1e-7)
                pull = (long - rest) / long * hold
                if shorter:
                    pull = np.minimum(pull, 0)
                push = push + net @ (way * pull[:, None])
            at = at + push * share * 0.9 * free
            off = ((at - skin) * out).sum(1)
            aside = at - skin - out * off[:, None]
            far = np.linalg.norm(aside, axis=1)
            at = at + out * np.clip(gap - off, 0, None)[:, None] - aside * (np.clip(far - slide, 0, None) / (far + 1e-9))[:, None]
        # Cloth that lies on the body is held by it.
        before += (at - before) * ((off < gap * 1.5) * 0.5)[:, None]
    set_coordinates(ob.data, at)


def under(objects, arms=True):
    """Everything a cloth can touch: garments, and of the body only the skin, not its helper surfaces."""
    verts, faces = [], []
    for ob in objects:
        base, skin = len(verts), group_weights(ob, "body") > 0.5
        keep = skin if skin.any() else np.ones(len(skin), bool)
        if not arms:
            keep &= limb(ob)[0] < 0.6
        verts += [tuple(v.co) for v in ob.data.vertices]
        faces += [tuple(base + i for i in p.vertices) for p in ob.data.polygons if all(keep[i] for i in p.vertices)]
    return BVHTree.FromPolygons(verts, faces)


def outside(ob, layers, gap=0.006, most=0.04):
    """Lifts a surface off the clothes beneath it, once, along directions smoothed enough not to cross."""
    tree = under(layers)
    co = coordinates(ob.data)
    out = spread(ob, normals(ob), 24)
    out /= np.linalg.norm(out, axis=1)[:, None].clip(1e-6)
    push = np.zeros(len(co))
    for i, p in enumerate(co):
        hit = tree.ray_cast((p + out[i] * 0.06).tolist(), (-out[i]).tolist(), 0.1)
        if hit[0]:
            push[i] = np.clip(0.06 - hit[3] + gap, 0, most)
    push = spread(ob, spread(ob, push, 5, peak=True), 4)
    set_coordinates(ob.data, co + out * push[:, None])
    return ob


ARM = [f"{b}_{s}" for b in ("upperarm", "lowerarm", "hand", *(f"{f}_0{i}" for f in ("thumb", "index", "middle", "ring", "pinky") for i in (1, 2, 3))) for s in "lr"]
LEG = [f"{b}_{s}" for b in ("thigh", "calf", "foot", "ball") for s in "lr"]


def limb(ob):
    """(arm, leg) weight of every vertex, 0 to 1."""
    return group_weights(ob, *ARM).clip(0, 1), group_weights(ob, *LEG).clip(0, 1)


def arm_place(frame, co):
    """For points near an arm: (share of the way from shoulder to wrist, angle around the bone, metres from it)."""
    p = co.copy()
    p[:, 0] = np.abs(p[:, 0])
    a, b, c = (frame.bone(f"{n}_l") for n in ("upperarm", "lowerarm", "hand"))
    la, lb = np.linalg.norm(b - a), np.linalg.norm(c - b)
    parts = []
    for start, end, base, long in ((a, b, 0.0, la), (b, c, la, lb)):
        way = (end - start) / long
        side = np.cross(way, [0, 1, 0]); side /= np.linalg.norm(side)
        up = np.cross(way, side)
        q = p - start
        t = q @ way
        flat = q - np.outer(t, way)
        parts.append((base + t, np.arctan2(flat @ side, flat @ up), np.linalg.norm(flat, axis=1), t))
    upper, lower = parts
    # Before or after the elbow.
    on_lower = smoothstep(-0.03, 0.03, lower[3])
    t = upper[0] * (1 - on_lower) + lower[0] * on_lower
    turn = np.where(on_lower > 0.5, lower[1], upper[1])
    return t / (la + lb), turn, np.where(on_lower > 0.5, lower[2], upper[2]), la + lb


def folds(points, seed, size, stretch=(1, 1, 1), detail=0.35):
    """0 in the sharp valleys to about 1 on the rounded ridges. A small `stretch` makes folds run along that axis."""
    shift = np.array([seed * 7.31, seed * 3.17, seed * 5.71])
    q = points * np.array(stretch) / size + shift
    value = np.array([abs(noise.noise(p)) * 2.4 + detail * abs(noise.noise((p[0] * 2.1 + 9, p[1] * 2.1, p[2] * 2.1))) * 1.6 for p in q.tolist()])
    return np.clip(value, 0, 1.3)


def attribute(ob, name, values):
    layer = ob.data.attributes.get(name) or ob.data.attributes.new(name, "FLOAT", "POINT")
    layer.data.foreach_set("value", np.asarray(values, dtype=np.float32))


def thicken(ob, by=0.004):
    m = ob.modifiers.new("thick", "SOLIDIFY")
    m.thickness, m.offset, m.use_rim = by, 1, True
    active(ob)
    bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
    bpy.ops.object.modifier_apply(modifier=m.name)


def finish(ob, material, thick=0.004, smooth=True):
    if thick:
        thicken(ob, thick)
    ob.data.materials.clear()
    ob.data.materials.append(material)
    for p in ob.data.polygons:
        p.use_smooth = smooth
        p.material_index = 0
    return ob


def new_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    made = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(made)
    return made


def weave(ob, u, v, turn=None):
    """Writes the thread map, in metres. `turn` is the circumference at which `u` starts over."""
    layer = ob.data.uv_layers.get("weave") or ob.data.uv_layers.new(name="weave")
    uv = np.empty((len(ob.data.loops), 2))
    loops = np.empty(len(ob.data.loops), dtype=int)
    ob.data.loops.foreach_get("vertex_index", loops)
    for p in ob.data.polygons:
        s = slice(p.loop_start, p.loop_start + p.loop_total)
        i = loops[s]
        here = u[i]
        if turn is not None:
            full = turn[i[0]]
            here = here - np.round((here - here[0]) / full) * full
        uv[s, 0], uv[s, 1] = here, v[i]
    layer.data.foreach_set("uv", uv.ravel().astype(np.float32))


def wrap(ob, frame):
    """A cloth grid around trunk and limbs, for patterns that need threads or rings in rows."""
    co = coordinates(ob.data)
    arm, _ = limb(ob)
    share, angle, _, long = arm_place(frame, co)
    on_arm = arm > 0.5
    round_body = np.arctan2(co[:, 0], -(co[:, 1] - CENTRE[1]))
    radius = np.where(on_arm, 0.062, 0.17)
    weave(ob, np.where(on_arm, angle, round_body) * radius, np.where(on_arm, share * long, co[:, 2]), 2 * math.pi * radius)


def weigh(ob, weights):
    for bone, w in weights.items():
        g = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
        for i, value in enumerate(w):
            if value > 0.001:
                g.add([i], float(value), "REPLACE")


def bind(ob, frame):
    ob.parent = frame.rig
    if not any(m.type == "ARMATURE" for m in ob.modifiers):
        ob.modifiers.new("rig", "ARMATURE").object = frame.rig


def rigid(ob, frame, bone):
    """Hangs something hard on one bone. Coordinates stay in the body's rest pose."""
    g = ob.vertex_groups.get(bone) or ob.vertex_groups.new(name=bone)
    g.add(range(len(ob.data.vertices)), 1.0, "REPLACE")
    bind(ob, frame)
    return ob


def borrow(ob, frame):
    """Copies weights from the nearest skin."""
    m = ob.modifiers.new("weights", "DATA_TRANSFER")
    m.object = frame.body
    m.use_vert_data = True
    m.data_types_verts = {"VGROUP_WEIGHTS"}
    m.vert_mapping = "POLYINTERP_NEAREST"
    active(ob)
    bpy.ops.object.datalayout_transfer(modifier=m.name)
    bpy.ops.object.modifier_apply(modifier=m.name)
    names = {b.name for b in frame.rig.data.bones}
    for g in list(ob.vertex_groups):
        if g.name not in names:
            ob.vertex_groups.remove(g)
    bind(ob, frame)
    return ob


def trunk_only(ob):
    """Takes the arms' pull off something stiff on the trunk."""
    for g in list(ob.vertex_groups):
        if g.name.startswith(("upperarm", "lowerarm", "hand", "thigh", "calf")):
            ob.vertex_groups.remove(g)
    # Beside the armpit only the arm pulled. What is left alone there belongs to the chest.
    alone = [v.index for v in ob.data.vertices if not any(g.weight for g in v.groups)]
    if alone:
        (ob.vertex_groups.get("spine_03") or ob.vertex_groups.new(name="spine_03")).add(alone, 1.0, "REPLACE")
    return ob


def piping(ob, material, radius=0.004, sides=6):
    """A cord along every open border: rolled rims on metal, sewn edges on cloth. Call before `finish`."""
    single = border_edges(ob.data)
    follow = {}
    for a, b in single.tolist():
        follow.setdefault(a, []).append(b)
        follow.setdefault(b, []).append(a)
    co = coordinates(ob.data)
    names = [g.name for g in ob.vertex_groups]
    verts, faces, source, seen = [], [], [], set()
    for start in follow:
        if start in seen:
            continue
        loop, here, before = [start], start, None
        seen.add(start)
        while True:
            ahead = [n for n in follow[here] if n != before and n not in seen]
            if not ahead:
                break
            before, here = here, ahead[0]
            seen.add(here)
            loop.append(here)
        if len(loop) < 6:
            continue
        path = co[loop]
        for _ in range(3):
            path = (np.roll(path, 1, 0) + path * 2 + np.roll(path, -1, 0)) / 4
        base, n = len(verts), len(loop)
        for i in range(n):
            way = path[(i + 1) % n] - path[i - 1]
            way /= np.linalg.norm(way) + 1e-9
            side = np.cross(way, [0.13, 0.21, 0.97]); side /= np.linalg.norm(side) + 1e-9
            up = np.cross(way, side)
            for j in range(sides):
                a = 2 * math.pi * j / sides
                verts.append(path[i] + (side * math.cos(a) + up * math.sin(a)) * radius)
                source.append(loop[i])
        faces += [(base + i * sides + j, base + ((i + 1) % n) * sides + j, base + ((i + 1) % n) * sides + (j + 1) % sides, base + i * sides + (j + 1) % sides) for i in range(n) for j in range(sides)]
    made = new_object(f"{ob.name}.edge", verts, faces)
    for name in names:
        weights = group_weights(ob, name)[source]
        if weights.any():
            weigh(made, {name: weights})
    return finish(made, material, 0)


def dressed(made, frame):
    bind(made, frame)
    return made


# ── Garments ──

def tunic(frame, material, sleeve=0.95, ease=0.016, hem=None, flare=0.12, pleats=9, trim=0.05, name="tunic", neck=0.0, slit=False, seed=1, bell=0.012, loose=1.0, over=(), band=True, edge=None, tight=False):
    """Upper part and skirt as one robe that is belted at the waist. `sleeve` is the share of the arm it covers, `loose`
    how deep the folds are."""
    top = piece(frame, name, levels=2)
    waist = frame.waist
    arm, _ = limb(top)
    share, _, _, long = arm_place(frame, coordinates(top.data))
    relax(top, 26)
    collar = lambda co: np.hypot(co[:, 0] * 0.92, co[:, 1] + 0.025 + (co[:, 2] - frame.neck) * 0.25) - (0.066 + neck)
    def field(co):
        reach = np.where(arm > 0.5, (sleeve - share) * long, 1.0)
        open_neck = np.where(co[:, 2] > frame.neck - 0.1, collar(co), 1.0)
        return np.minimum.reduce([co[:, 2] - (waist - 0.045), reach, open_neck])
    cut(top, field)
    arm, _ = limb(top)
    co = coordinates(top.data)
    share, angle, _, long = arm_place(frame, co)
    on_arm = smoothstep(0.35, 0.65, arm)
    belt_near = smoothstep(waist + 0.02, waist + 0.1, co[:, 2])
    # Trunk: folds rise from the belt, soften on the chest and pull in from the armpits.
    rise = folds(np.stack([co[:, 0], co[:, 1], co[:, 2] + np.abs(co[:, 0]) * 0.8], 1), seed, 0.05, (1, 1, 0.2)) * smoothstep(waist + 0.24, waist + 0.04, co[:, 2])
    chest = folds(np.stack([co[:, 0], co[:, 1], co[:, 2] - np.abs(co[:, 0]) * 1.1], 1), seed + 4, 0.11, (0.5, 1, 1.0)) * smoothstep(waist + 0.02, waist + 0.16, co[:, 2]) * smoothstep(frame.shoulder + 0.06, frame.shoulder - 0.04, co[:, 2])
    # Sleeves: rings that slip down the arm, closest together at elbow and wrist.
    ring = np.stack([share * long, np.sin(angle) * 0.07, np.cos(angle) * 0.07], 1)
    slack = np.exp(-((share - 0.5) / 0.14) ** 2) * 0.7 + smoothstep(sleeve - 0.35, sleeve - 0.04, share) * smoothstep(sleeve, sleeve - 0.03, share)
    sleeves = folds(ring + np.stack([angle * 0.012, angle * 0, angle * 0], 1), seed + 7, 0.042, (1, 0.45, 0.45)) * (0.25 + slack)
    depth = loose * ((1 - on_arm) * (rise * 0.014 + chest * 0.009) + on_arm * sleeves * 0.0125)
    cuff = smoothstep(sleeve - 0.035, sleeve - 0.005, share) * on_arm
    blouse = smoothstep(waist - 0.01, waist + 0.05, co[:, 2]) * smoothstep(waist + 0.18, waist + 0.06, co[:, 2]) * 0.009 * loose
    amount = 0.006 + (ease - 0.006) * np.where(on_arm > 0.5, 1, belt_near) + bell * smoothstep(0.1, 0.9, share) * on_arm + depth * (1 - cuff) + blouse * (1 - on_arm)
    if tight:
        amount = amount - cuff * (ease + bell) * 0.75
    skin, out = co, normals(top)
    inflate(top, amount)
    relax(top, 1, 0.35)
    if not tight:
        yoke = lambda p: smoothstep(frame.shoulder + 0.02, frame.shoulder - 0.1, p[:, 2])
        bones = {k: frame.bone(f"lowerarm_{s}") - frame.bone(f"upperarm_{s}") for s, k in (("l", 1), ("r", -1))}
        def longer(way, p):
            down = bones[1] / np.linalg.norm(bones[1]) * np.stack([np.sign(p[:, 0]), np.ones(len(p)), np.ones(len(p))], 1)
            sleeve = smoothstep(frame.bone("upperarm_l")[0] + 0.02, frame.bone("upperarm_l")[0] + 0.08, np.abs(p[:, 0]))
            along = (way * down).sum(1) ** 2
            level = way[:, 2] ** 2
            low = smoothstep(waist + 0.26, waist + 0.06, p[:, 2])
            return 1 + loose * (sleeve * (0.1 + 0.16 * along) + (1 - sleeve) * yoke(p) * ((0.09 + 0.16 * low) * (1 - level) + 0.04 * level))
        edge_ = np.zeros(len(co)); edge_[border_edges(top.data).ravel()] = 1
        settle(top, skin, out, longer, np.clip(edge_ + cuff, 0, 1), seed=seed)
    if over:
        outside(top, over)
    bands = np.full(len(co), 2.0)
    if trim and sleeve > 0.25:
        bands = np.where((on_arm > 0.5) & (share > sleeve - 0.14), (sleeve - share) * long / trim, bands)
        if band and sleeve > 0.5:
            bands = np.where((on_arm > 0.5) & (share < 0.5) & (share > 0.22), (share - 0.24) * long / trim, bands)
    if trim and neck < 0.03:
        # Collar and the slit below it.
        bands = np.where((co[:, 2] > frame.neck - 0.1) & (arm < 0.3), np.minimum(bands, collar(co) / trim * 1.3), bands)
        front = np.where((co[:, 1] < -0.02) & (arm < 0.1), 0.54 + np.maximum(np.abs(co[:, 0]) / 0.045, (frame.neck - 0.25 - co[:, 2]) / 0.03), 2.0)
        bands = np.where(bands > 1, np.minimum(front, 2.0), bands)
    attribute(top, "edge", bands)
    wrap(top, frame)
    made = [top]
    extra = [dressed(piping(top, edge or material, 0.0035), frame)]
    finish(top, material, 0.003)
    if hem is not None:
        below = skirt(frame, material, waist, hem, flare, pleats, trim, f"{name}.skirt", slit, seed, edge)
        made.append(below[0])
        extra += below[1:]
    return made + extra


def fall(frame, start, across, down, held, seam=None, seconds=2.0, soft=1.0, seed=1, solid=None):
    """Lets cloth fall around the legs, or over `solid`. `start` is a grid of points (rows, columns, 3) that closes around the body,
    `across` and `down` are the cut of the cloth: lengths between neighbours, per row or per point. `held` are the rows, or
    the points, that stay. Below row `seam`
    the cloth is open at column 0. Cloth barely stretches, so what is cut wider than the body has to fold."""
    rows, cols = start.shape[:2]
    rng = np.random.default_rng(seed)
    fixed = np.repeat(np.arange(rows)[:, None] < held, cols, 1) if np.isscalar(held) else held
    move = 1.0 - fixed
    at = start + rng.normal(0, 0.001, start.shape) * move[..., None]
    before, steps = at.copy(), int(seconds * 60 * 12)
    dt = seconds / steps
    across, down = (np.repeat(v[:, None], cols, 1) if v.ndim == 1 else v for v in (np.asarray(across), np.asarray(down)))
    if solid is None:
        ladder = np.linspace(start[..., 2].min() - 0.06, start[..., 2].max() + 0.03, 48)
        body = np.array([frame.hull(max(z, frame.ankle + 0.12))[2] for z in ladder]) + 0.004
    shut = np.ones((rows, cols), bool)
    if seam is not None:
        shut[seam:, cols - 1] = False
    slant = lambda wide: np.hypot((wide[:-1] + wide[1:]) / 2, down)
    # (rows below, columns beside, rest length, how soft): threads, then the slant, then bending.
    links = [(0, 1, across, 0.0), (1, 0, down, 0.0), (1, 1, slant(across), 2e-7), (1, -1, slant(np.roll(across, 1, 1)), 2e-7), (0, 2, across + np.roll(across, -1, 1), 2e-4 * soft), (2, 0, down[:-1] + down[1:], 2e-5 * soft),
             (0, 4, sum(np.roll(across, -k, 1) for k in range(4)), 4e-3 * soft)]
    for _ in range(steps):
        speed = (at - before) / dt * (1 - 1.6 * dt)
        speed[..., 2] -= 9.81 * dt
        before = at.copy()
        at = at + speed * dt * move[..., None]
        for i, j, rest, give in links:
            top, low = at[:rows - i], np.roll(at, -j, 1)[i:]
            way = low - top
            far = np.sqrt((way ** 2).sum(-1)) + 1e-9
            wa, wb = move[:rows - i], np.roll(move, -j, 1)[i:]
            pull = (far - rest) / far / (wa + wb + give / dt ** 2 + 1e-9)
            if 2 in (i, j) or j == 4:
                pull = np.minimum(pull, 0)
            if seam is not None and j:
                broken = np.zeros((rows - i, cols), bool)
                broken[max(0, seam - i):, (cols - j if j > 0 else 0):(cols if j > 0 else -j)] = True
                pull = np.where(broken, 0, pull)
            # Everybody moves at once, by half, which is steadier than one after the other.
            push = way * (pull * 0.45)[..., None]
            at[:rows - i] += push * wa[..., None]
            shift = np.zeros_like(at); shift[i:] = push * wb[..., None]
            at -= np.roll(shift, j, 1)
        # Out of the body, and a little held back by it.
        if solid is not None:
            deep, way = solid.meet(at, 0.012)
            at += way * (deep * move)[..., None]
            before += (at - before) * ((deep > 0) * move * 0.5)[..., None]
            continue
        out = at[..., :2] - CENTRE
        reach = np.hypot(out[..., 0], out[..., 1]) + 1e-9
        angle = np.arctan2(out[..., 0], -out[..., 1]) / (2 * math.pi) % 1 * AROUND
        layer = np.clip((at[..., 2] - ladder[0]) / (ladder[1] - ladder[0]), 0, 46.999)
        k, a = layer.astype(int), angle.astype(int) % AROUND
        u, v = layer - k, angle - np.floor(angle)
        wall = (body[k, a] * (1 - v) + body[k, (a + 1) % AROUND] * v) * (1 - u) + (body[k + 1, a] * (1 - v) + body[k + 1, (a + 1) % AROUND] * v) * u
        deep = np.clip(wall - reach, 0, None) * move
        at[..., :2] += out / reach[..., None] * deep[..., None]
        rub = (deep > 0)[..., None] * 0.35
        before[..., :2] += (at - before)[..., :2] * rub
    return at


def hanging(frame, co, top):
    """A skirt follows the hips at the belt and the legs further down."""
    below = smoothstep(top - 0.02, frame.crotch - 0.05, co[:, 2])
    left = smoothstep(-0.13, 0.13, co[:, 0])
    low = smoothstep(frame.knee + 0.12, frame.knee - 0.15, co[:, 2]) * 0.6
    return {"pelvis": 1 - below, "thigh_l": below * left * (1 - low), "thigh_r": below * (1 - left) * (1 - low), "calf_l": below * left * low, "calf_r": below * (1 - left) * low}


def skirt(frame, material, top, hem, flare=0.12, pleats=9, trim=0.05, name="skirt", slit=False, seed=1, edge=None):
    """Hangs from the belt in folds that start at random places and grow towards the hem."""
    long, rows, cols = top + 0.012 - hem, max(10, round((top - hem) / 0.019)), AROUND // 2
    zs = np.linspace(top + 0.012, hem, rows)
    radius, widest = [], None
    for z in zs:
        angles, way, reach = frame.hull(max(z, frame.knee))
        widest = reach if widest is None else np.maximum(reach, widest)
        radius.append(widest)
    depth = np.linspace(0, 1, rows)
    waves = sum(np.sin(angles[::2] * k + seed * (k + 1.7)) / k for k in (pleats, pleats + 2, pleats * 2 - 1))
    r = np.array(radius)[:, ::2] + 0.006 + depth[:, None] * (flare * long + 0.03 * waves)
    start = np.stack([CENTRE[0] + way[::2, 0] * r, CENTRE[1] + way[::2, 1] * r, np.repeat(zs[:, None], cols, 1)], -1)
    # The cut: as wide as the body at the belt, wider by `flare` of a full circle at the hem.
    belt_round = np.linalg.norm(np.diff(start[0], axis=0, append=start[0][:1]), axis=1).sum()
    across = (belt_round * 1.3 + 2 * math.pi * depth * long * (0.25 + flare)) / cols
    solid = None
    if frame.seat:
        ring = frame.seat.there(start[0], {"pelvis": np.ones(cols)})
        start = seat.laid(ring, rows, long)
        solid = frame.seat.solid(ring.min(0) - [long, long, long + 0.1], ring.max(0) + [long, long, 0.08], sheets=False)
    hung = fall(frame, start, across, np.full(rows - 1, long / (rows - 1)), 2, seam=int(rows * 0.3) if slit else None, seed=seed, solid=solid)
    fine = max(12, int((top - hem) / 0.011))
    zs, depth = np.linspace(top + 0.012, hem, fine), np.linspace(0, 1, fine)[:, None]
    ring = np.concatenate([hung[:, -4:], hung, hung[:, :4]], 1)
    verts = ndimage.map_coordinates(ring, np.stack(np.meshgrid(np.linspace(0, rows - 1, fine), 4 + np.arange(AROUND) / 2, [0, 1, 2], indexing="ij")), order=3, mode="nearest").reshape(-1, 3)
    weights = hanging(frame, verts, top) if not frame.seat else frame.seat.weights(verts)
    if frame.seat:
        verts = frame.seat.back(verts, weights)
    rows = fine
    gap = {0, AROUND - 1} if slit else set()
    faces = [(i * AROUND + j, (i + 1) * AROUND + j, (i + 1) * AROUND + (j + 1) % AROUND, i * AROUND + (j + 1) % AROUND) for i in range(rows - 1) for j in range(AROUND) if not (j in gap and i > rows * 0.3)]
    made = new_object(name, verts, faces)
    weigh(made, weights)
    bind(made, frame)
    attribute(made, "edge", np.repeat((zs - hem) / trim if trim else np.full(rows, 2.0), AROUND))
    turn = 2 * math.pi * 0.2
    weave(made, np.tile(angles * 0.2, rows), np.repeat(zs, AROUND), np.full(len(verts), turn))
    extra = dressed(piping(made, edge or material, 0.0035), frame)
    return [finish(made, material, 0.003), extra]


def drape(frame, material, begin, spread_, length, name="drape", layers=(), slack=0.5, taut=1.0, arms=True, flare=0.0, pleats=7, seed=1, gap=0.012, head=True, edge=None, trim=0.0, bones=None, free=None, full=0.3, sheet=0.0):
    """Cloth that hangs from a line and lies over whatever is below: headcloths, veils, capes, mail curtains.
    `begin(angle)` gives a start point; `spread_` are the first and last angle, 0 is the front, in degrees. The cloth is a
    string from the line over the body in each direction, and then falls; `taut` is how far it spans hollows. `length` may differ per angle.
    Below the height `free` nothing holds it and it falls as real cloth does, `full` wider at the end than what it covers.
    A `sheet` is one flat piece instead, gathered along the line: that much wider than the line itself."""
    tree = under([frame.body, *layers], arms)
    first, last = (math.radians(a) for a in spread_)
    closed = last - first > 6.28
    reach = length if callable(length) else lambda a: length
    cols, rows = max(40, int((last - first) / math.radians(1.5 if sheet else 2.0))), 80 if sheet else 64
    rng = np.random.default_rng(seed)
    verts = np.zeros((rows, cols, 3))
    hang = np.zeros((rows, cols))
    for j in range(cols):
        a = first + (last - first) * j / (cols - 1)
        start = np.asarray(begin(a), float)
        way = np.array([math.sin(a), -math.cos(a), 0])
        r0 = (start - [0, CENTRE[1], 0]) @ way
        side = start - way * r0
        side[2] = 0
        goal = reach(a)
        zs = np.linspace(start[2], start[2] - goal * 1.02, 90)
        body = []
        for z in zs:
            origin = side * 1.0 + way * 0.6
            hit = tree.ray_cast((origin[0], origin[1], z), (-way).tolist(), 0.75)
            body.append(0.6 - hit[3] + gap if hit[0] else -1.0)
        body = np.array(body)
        body[0] = max(r0, -1)
        # The taut string: from each contact to the next along the widest slope.
        line, i = np.full(len(zs), r0), 0
        while i < len(zs) - 1:
            slope = (body[i + 1:] - line[i]) / (np.arange(i + 1, len(zs)) - i)
            k = int(np.argmax(slope))
            if slope[k] <= 0:
                line[i:] = line[i]
                break
            line[i:i + k + 2] = line[i] + slope[k] * np.arange(k + 2)
            i += k + 1
        # Soft cloth falls straight down until something carries it.
        line = np.maximum(line, r0) * taut + np.maximum.accumulate(np.maximum(body, r0)) * (1 - taut)
        line = line + flare * smoothstep(0.1, 1.0, (start[2] - zs) / goal) * goal
        path = np.stack([line, zs], 1)
        step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        want = np.linspace(0, min(goal, step[-1]), rows)
        r, z = np.interp(want, step, path[:, 0]), np.interp(want, step, path[:, 1])
        verts[:, j] = side + way * r[:, None]
        verts[:, j, 2] = z
        hang[:, j] = want
    # Neighbours pull on each other.
    for _ in range(14):
        if closed:
            verts[1:, -1] = verts[1:, 0]
            ring = verts[1:, :-1]
            verts[1:, :-1] = (np.roll(ring, 1, 1) + ring * 2 + np.roll(ring, -1, 1)) / 4
            verts[1:, -1] = verts[1:, 0]
        else:
            verts[1:, 1:-1] = (verts[1:, :-2] + verts[1:, 1:-1] * 2 + verts[1:, 2:]) / 4
        verts[1:-1] = (verts[:-2] + verts[1:-1] * 2 + verts[2:]) / 4
    angles = np.linspace(first, last, cols)
    longest = hang.max()
    fold = np.zeros((rows, cols))
    for k in range(pleats * 2):
        at, wide = first + (k + 0.5 + rng.uniform(-0.3, 0.3)) / (pleats * 2) * (last - first), (last - first) / pleats * rng.uniform(0.16, 0.3)
        sway, begins = rng.uniform(-0.2, 0.2), rng.uniform(0, 0.25)
        grow = np.clip(hang / longest - begins, 0, None) ** 0.7
        fold += np.exp(-np.abs((angles - at - sway * hang / longest) / wide) ** 2.2) * grow * rng.uniform(0.5, 1.0)
    out = np.stack([np.sin(angles), -np.cos(angles), np.zeros(cols)], 1)
    verts += out[None] * (fold * 0.05 * slack)[:, :, None]
    if not bones and head:
        def bones(co):
            low = smoothstep(frame.neck + 0.1, frame.neck - 0.03, co[:, 2])
            return {"head": 1 - low, "spine_03": low}
    sat = frame.seat or (seat.Seat(frame, seat.AT_EASE) if sheet else None)
    if free is not None:
        # The last column of a closed cloth is its first.
        grid = verts[:, :-1] if closed else verts
        across, down = np.linalg.norm(np.roll(grid, -1, 1) - grid, axis=2), np.linalg.norm(np.diff(grid, axis=0), axis=2)
        held = (np.arange(rows)[:, None] < 2) | (hang[:, :grid.shape[1]] < hang[-1, :grid.shape[1]].max() * 0.12) | (grid[..., 2] > free)
        across = across * (1 + full * smoothstep(0, 0.6, np.linspace(0, 1, rows)))[:, None]
        if sheet:
            # Cut flat: neighbours are as far apart as they are on the table.
            along = np.linalg.norm(np.roll(grid[0], -1, 0) - grid[0], axis=1) * sheet
            flat = hang[:, :grid.shape[1]]
            across, down = np.hypot(along, np.roll(flat, -1, 1) - flat), np.diff(flat, axis=0)
        points = grid.reshape(-1, 3)
        if sat:
            weights = bones(points)
            points = sat.there(points, weights)
            solid = sat.solid(points.min(0) - 0.1, points.max(0) + [0.1, 0.3, 0.05])
        else:
            solid = seat.standing(frame.body, layers, points.min(0) - 0.12, points.max(0) + 0.05, arms)
        grid = fall(frame, points.reshape(grid.shape), across, down, held, seam=None if closed else 0, soft=40.0 if sheet else 2.0, seed=seed, solid=solid)
        if sat:
            grid = sat.back(grid.reshape(-1, 3), weights).reshape(grid.shape)
            if closed:
                weights = {b: np.c_[w.reshape(rows, -1), w.reshape(rows, -1)[:, :1]].ravel() for b, w in weights.items()}
        verts = np.concatenate([grid, grid[:, :1]], 1) if closed else grid
    flat = verts.reshape(-1, 3)
    made = new_object(name, flat, [(i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1) for i in range(rows - 1) for j in range(cols - 1)])
    relax(made, 2, 0.4)
    co = coordinates(made.data)
    if free is not None and sat:
        weigh(made, weights)
    elif bones:
        weigh(made, bones(co))
    bind(made, frame)
    s = hang.ravel()
    end = np.tile(hang[-1], rows)
    u = np.tile((angles - first) * 0.16, rows)
    weave(made, u, -s)
    if trim:
        attribute(made, "edge", (end - s) / trim if closed else np.minimum((end - s) / trim, np.minimum(u - u.min(), u.max() - u) / trim))
    else:
        attribute(made, "edge", np.full(len(co), 2.0))
    extra = dressed(piping(made, edge or material, 0.003), frame)
    return [finish(made, material, 0.0025), extra]


def trousers(frame, material, ease=0.034, name="trousers", seed=1, greaves=False):
    """Wide at the thigh, sagging in rolls over the place where they are tied or tucked in. Under `greaves` they are bound
    close from the knee down."""
    low = frame.ankle + 0.17
    tuck = frame.knee + 0.01 if greaves else low + 0.02
    made = piece(frame, name, levels=2)
    arm, _ = limb(made)
    cut(made, lambda co: np.minimum.reduce([frame.waist + 0.02 - co[:, 2], co[:, 2] - low, 0.5 - arm]))
    relax(made, 26)
    co = coordinates(made.data)
    z = co[:, 2]
    full = smoothstep(tuck - 0.01, tuck + 0.07, z) * smoothstep(frame.waist, frame.hip - 0.02, z)
    # Nothing may bulge where the legs meet.
    apart = smoothstep(0.015, 0.08, np.abs(co[:, 0]))
    sag = smoothstep(tuck + 0.26, tuck + 0.04, z)
    long = folds(co, seed, 0.055, (1, 1, 0.2)) * (1 - sag) * 0.016
    rolls = folds(co, seed + 9, 0.05, (0.4, 0.4, 1.2)) * sag * 0.022
    skin, out = co, normals(made)
    inflate(made, 0.006 + full * (0.25 + 0.75 * apart) * (ease * (0.6 + 0.4 * sag) + long + rolls))
    relax(made, 1, 0.35)
    def longer(way, p):
        level = way[:, 2] ** 2
        slack = smoothstep(tuck - 0.01, tuck + 0.06, p[:, 2]) * smoothstep(frame.waist, frame.hip - 0.02, p[:, 2]) * smoothstep(0.01, 0.05, np.abs(p[:, 0]))
        return 1 + slack * (ease / 0.034) * (0.26 * (1 - level) + level * (0.07 + 0.16 * smoothstep(tuck + 0.28, tuck + 0.08, p[:, 2])))
    settle(made, skin, out, longer, 1 - smoothstep(0, 0.02, np.minimum(z - (tuck if greaves else low + 0.02), frame.waist - z)), seed=seed, slide=0.03)
    finer(made)
    co = coordinates(made.data)
    # Finer creases below the hem of a tunic, where they show.
    seen = co[:, 2] < tuck + 0.34
    z, fine = co[seen, 2], np.zeros(len(co))
    fine[seen] = (folds(co[seen], seed + 20, 0.03, (0.45, 0.45, 1.1)) * 0.007 + folds(co[seen], seed + 21, 0.017, (0.5, 0.5, 1.0)) * 0.003) * smoothstep(tuck + 0.34, tuck + 0.12, z) * smoothstep(0, 0.05, z - (tuck if greaves else low))
    inflate(made, fine)
    attribute(made, "edge", np.full(len(co), 2.0))
    wrap(made, frame)
    return [finish(made, material, 0.003)]


def boots(frame, material, high=0.24, name="boots", sole=None, straps=None):
    """Two pieces of leather sewn at heel and instep, on a welted sole: with `straps`, or with the top turned down."""
    made = piece(frame, name)
    cut(made, lambda co: frame.ankle + high + 0.05 - co[:, 2])
    finer(made, 2)
    cut(made, lambda co: frame.ankle + high - co[:, 2])
    relax(made, 130, 0.5)
    co = coordinates(made.data)
    z = co[:, 2]
    creases = folds(co, 3, 0.04, (0.35, 0.35, 1.2)) * np.exp(-((z - frame.ankle - 0.035) / 0.055) ** 2)
    shaft = smoothstep(frame.ankle + 0.03, frame.ankle + 0.08, z)
    slump = folds(co, 11, 0.045, (0.3, 0.3, 1.3)) * 0.007 * shaft + folds(co, 12, 0.02, (0.3, 0.3, 1.2)) * 0.003 * smoothstep(frame.ankle - 0.03, frame.ankle + 0.02, z)
    cuff = 0 if straps or high < 0.2 else 0.006 * smoothstep(frame.ankle + high - 0.046, frame.ankle + high - 0.042, z)
    inflate(made, 0.01 + 0.005 * shaft + creases * 0.009 + slump * (1 if np.ndim(cuff) == 0 else cuff == 0) + cuff)
    co = coordinates(made.data)
    bottom = 0.004
    co[:, 2] = np.maximum(co[:, 2], bottom)
    set_coordinates(made.data, co)
    attribute(made, "edge", (frame.ankle + high - co[:, 2]) / 0.03)
    wrap(made, frame)
    # Slimmer than the bare foot with its spread toes, and drawn to a blunt point.
    co = coordinates(made.data)
    seam = np.zeros(len(co))
    for side in (1, -1):
        mine = (co[:, 0] * side > 0) & (co[:, 2] < frame.ankle + 0.04)
        foot = co[mine]
        toe, heel = foot[:, 1].min(), foot[:, 1].max()
        ahead = np.clip((heel - foot[:, 1]) / (heel - toe), 0, 1)
        tread = foot[foot[:, 2] < 0.05]
        middle = np.array([np.median(tread[np.abs(tread[:, 1] - y) < 0.02][:, 0]) if (np.abs(tread[:, 1] - y) < 0.02).sum() > 3 else np.nan for y in np.linspace(heel, toe, 9)])
        middle = np.interp(ahead, np.linspace(0, 1, 9), ndimage.gaussian_filter1d(np.interp(np.arange(9), np.flatnonzero(~np.isnan(middle)), middle[~np.isnan(middle)]), 1))
        low = smoothstep(frame.ankle + 0.04, frame.ankle - 0.02, foot[:, 2])
        slim = 1 - low * (0.1 + 0.16 * smoothstep(0.72, 1.0, ahead))
        foot[:, 0] = middle + (foot[:, 0] - middle) * slim
        foot[:, 2] *= 1 - 0.12 * low * smoothstep(0.55, 0.9, ahead)
        # Where the toes bend, the leather has creases.
        foot[:, 2] -= 0.0028 * sum(np.exp(-((ahead - at - 0.35 * np.abs(foot[:, 0] - middle)) / 0.011) ** 2) for at in (0.61, 0.655, 0.7)) * smoothstep(0.02, 0.035, foot[:, 2])
        co[mine] = foot
        half = co[:, 0] * side > 0
        instep = np.abs(co[:, 1] - heel + 0.46 * (heel - toe) + 0.6 * (co[:, 2] - frame.ankle))
        back = np.where(co[:, 1] > frame.bone("foot_l")[1] + 0.02, np.abs(co[:, 0] - middle[np.argmin(ahead)]), 1)
        seam[half] = np.maximum(0, 0.02 - np.minimum(np.where(co[:, 2] < frame.ankle + 0.035, instep, 1), back))[half]
    set_coordinates(made.data, co)
    attribute(made, "seam", seam)
    out = [made]
    for side in "lr":
        # A welted sole that follows the outline of the foot.
        foot = co[(co[:, 2] < 0.035) & ((co[:, 0] > 0) == (side == "l"))][:, :2]
        middle = foot.mean(0)
        angles = np.linspace(0, 2 * math.pi, 40, endpoint=False)
        way = np.stack([np.cos(angles), np.sin(angles)], 1)
        # Radial reach keeps the waist of the foot.
        rel = foot - middle
        reach = np.array([np.max((rel @ w)[np.abs(rel @ [-w[1], w[0]]) < 0.018], initial=0.03) for w in way]) + 0.005
        for _ in range(2):
            reach = (np.roll(reach, 1) + reach * 2 + np.roll(reach, -1)) / 4
        ring = middle + way * reach[:, None]
        heel = ring[:, 1] > middle[1] + 0.055
        verts = [(x, y, 0.012) for x, y in ring] + [(x, y, -0.012 if h else -0.006) for (x, y), h in zip(ring, heel)]
        faces = [(j, (j + 1) % 40, 40 + (j + 1) % 40, 40 + j) for j in range(40)] + [tuple(range(40)), tuple(range(79, 39, -1))]
        base = new_object("sole", verts, faces)
        finish(base, sole or material, 0, smooth=False)
        borrow(base, frame)
        out.append(base)
    out.append(dressed(piping(made, straps or material, 0.005), frame))
    finish(made, material, 0.003)
    if straps:
        for lift in (0.5, 0.82) if high > 0.15 else (0.72,):
            for side in "lr":
                out += ring_on(frame, straps, side, frame.ankle + lift * high, co)
    return out


def gloves(frame, material, name="gloves"):
    """Leather on the hands, creased where they bend."""
    made = piece(frame, name, "body", 1)
    field = lambda co: np.where(np.abs(co[:, 0]) > 0.3, arm_place(frame, co)[0] - 0.9, -1) * 0.5
    cut(made, field)
    relax(made, 2, 0.4)
    co = coordinates(made.data)
    open_ = smoothstep(0.05, 0.0, field(co))
    inflate(made, 0.0032 + 0.004 * open_ + folds(co, 31, 0.012, (1.3, 0.5, 0.5)) * 0.0012 + folds(co, 32, 0.03, (1.4, 0.5, 0.5)) * 0.003 * open_, 2)
    attribute(made, "edge", np.full(len(co), 2.0))
    wrap(made, frame)
    return [dressed(piping(made, material, 0.0032), frame), finish(made, material, 0.0015)]


def ring_on(frame, material, side, z, boot, wide=0.017):
    """A strap around a boot, drawn tight, with its loose end through a buckle."""
    skin = boot[(np.abs(boot[:, 2] - z) < 0.012) & ((boot[:, 0] > 0) == (side == "l"))][:, :2]
    middle = (skin.min(0) + skin.max(0)) / 2
    angles = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    way = np.stack([np.cos(angles), np.sin(angles)], 1)
    r = ((skin - middle) @ way.T).max(0)
    for _ in range(2):
        r = (np.roll(r, 1) + r + np.roll(r, -1)) / 3
    verts = [(*(middle + way[j] * (r[j] + o)), z + h) for h, o in ((-wide / 2, -0.002), (-wide / 2, 0.0015), (0, 0.0025), (wide / 2, 0.0015), (wide / 2, -0.002)) for j in range(48)]
    faces = [(i * 48 + j, i * 48 + (j + 1) % 48, (i + 1) * 48 + (j + 1) % 48, (i + 1) * 48 + j) for i in range(4) for j in range(48)]
    # The buckle sits at the outer side.
    j = 0 if side == "l" else 24
    bpy.ops.mesh.primitive_torus_add(major_radius=0.0125, minor_radius=0.0018, major_segments=4, minor_segments=6)
    bow = bpy.context.object
    bow.data.transform(Matrix.Translation((*(middle + way[j] * (r[j] + 0.004)), z)) @ Matrix.Rotation(math.pi / 2, 4, "Y") @ Matrix.Rotation(math.pi / 4, 4, "Z"))
    return [rigid(finish(made, stuff, 0), frame, f"calf_{side}") for made, stuff in ((new_object("strap", verts, faces), material), (bow, bpy.data.materials["brass"]))]


def belt(frame, material, z=None, wide=0.045, out=0.005, name="belt", buckle=None, wound=0, tail=0.0, seed=1):
    """Follows the hull of everything worn under it. `wound` turns it into a sash of that many folds; `tail` hangs its
    end down."""
    z = z or frame.waist
    # Drawn tight, so that the cloth bulges over it.
    angles, way, r = frame.hull(z, out, band=0.012)
    rows = 15 if wound else 4
    heights = np.linspace(-wide / 2, wide / 2, rows)
    verts = []
    for i, h in enumerate(heights):
        if wound:
            bulge = 0.011 + 0.009 * np.abs(np.sin((i / (rows - 1) + 0.06 * np.sin(angles * 2 + seed)) * math.pi * wound)) ** 0.7
            lift = 0.006 * np.sin(angles * 2 + seed)
        else:
            bulge, lift = np.full(AROUND, 0.004 if 0 < i < rows - 1 else 0.0), 0
        ring = CENTRE + way * (r + bulge)[:, None]
        verts += [(x, y, z + h + (lift[j] if wound else 0)) for j, (x, y) in enumerate(ring)]
    faces = [(i * AROUND + j, i * AROUND + (j + 1) % AROUND, (i + 1) * AROUND + (j + 1) % AROUND, (i + 1) * AROUND + j) for i in range(rows - 1) for j in range(AROUND)]
    made = trunk_only(borrow(new_object(name, verts, faces), frame))
    weigh(made, {"spine_01": np.full(len(verts), 1.0)})
    attribute(made, "edge", np.full(len(verts), 2.0))
    weave(made, np.tile(angles * 0.17, rows), np.repeat(heights, AROUND), np.full(len(verts), 2 * math.pi * 0.17))
    finish(made, material, 0.003)
    parts = [made]
    front = lambda a: np.array([math.sin(a), -math.cos(a)]) * (np.interp(a % (2 * math.pi), angles, r)) + CENTRE
    if buckle:
        x, y = front(0.0)
        bpy.ops.mesh.primitive_torus_add(major_radius=wide * 0.55, minor_radius=0.0045, location=(x, y - 0.009, z), rotation=(math.pi / 2, 0, 0), major_segments=28, minor_segments=8)
        ring = bpy.context.object
        bpy.ops.object.transform_apply()
        parts.append(rigid(finish(ring, buckle, 0), frame, "spine_01"))
        # Mounts along the belt, as on Ayyubid and Mamluk ones.
        for k in range(1, 9):
            for s in (-1, 1):
                x, y = front(s * k * 0.2)
                bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.006, location=(x, y - 0.004, z))
                bpy.ops.object.transform_apply()
                parts.append(rigid(finish(bpy.context.object, buckle, 0), frame, "spine_01"))
    if tail:
        a = 0.42
        x, y = front(a)
        rows, cols = 30, 11
        down, over = np.linspace(0, 1, rows)[:, None], np.linspace(-0.5, 0.5, cols)[None]
        grid = np.stack(np.broadcast_arrays(x + over * 0.075 * (0.5 + 0.5 * down), y - 0.02 - 0.05 * down - 0.007 * np.sin(over * 15), z - down * tail), -1)
        across, step = np.linalg.norm(np.roll(grid, -1, 1) - grid, axis=2), np.linalg.norm(np.diff(grid, axis=0), axis=2)
        points, belted = grid.reshape(-1, 3), {"pelvis": np.ones(rows * cols)}
        if frame.seat:
            points = frame.seat.there(points, belted)
            solid = frame.seat.solid(points.min(0) - 0.25, points.max(0) + 0.2)
        else:
            solid = seat.standing(frame.body, frame.worn, points.min(0) - [0.12, 0.05, 0.12], points.max(0) + [0.12, 0.25, 0.05], False)
        points = fall(frame, points.reshape(grid.shape), across, step, 2, seam=0, seconds=1.2, seed=seed, solid=solid).reshape(-1, 3)
        # It goes with the skirt it lies on.
        weights = frame.seat.weights(points) if frame.seat else hanging(frame, points, frame.waist)
        if frame.seat:
            points = frame.seat.back(points, weights)
        ribbon = new_object("sash end", points, [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
        drop = np.repeat(np.linspace(0, 1, rows), cols)
        attribute(ribbon, "edge", (1 - drop) * tail / 0.05)
        weave(ribbon, np.tile(np.linspace(0, 0.07, cols), rows), -drop * tail)
        weigh(ribbon, weights)
        bind(ribbon, frame)
        parts.append(finish(ribbon, material, 0.0025))
    return parts
