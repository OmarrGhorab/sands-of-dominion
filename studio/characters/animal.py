"""Horses, camels, goats and gazelles, modelled from overlapping muscles that flow into each other. Lengths in metres; inside this file a
point is (x, forward, up), turned to Blender's axes (the animal looks along -Y) at the end."""
import math

import bpy
import numpy as np
from mathutils import Vector
from scipy.interpolate import PchipInterpolator
from skimage.measure import marching_cubes

from cloth import attribute, finish, new_object, relax, smoothstep, weigh
from fabric import Mix
from people import coordinates

CELL = 0.0075


def out(points):
    """From (x, forward, up) to Blender's axes."""
    p = np.asarray(points, float)
    return p * [1, -1, 1]


class Flesh:
    """A distance field on a grid over the left half of the body, and which bone each muscle belongs to."""

    def __init__(self, low, high):
        self.low = np.array([-0.02, *low])
        self.axes = [np.arange(a, b, CELL) for a, b in zip(self.low, (high[2], high[0], high[1]))]
        x, f, z = np.meshgrid(*self.axes, indexing="ij")
        self.at = np.stack([x, f, z], -1).astype(np.float32)
        self.field = np.full(x.shape, 1.0, np.float32)
        self.muscles = []

    def join(self, measure, bone, k=0.03):
        d = measure(self.at).astype(np.float32)
        h = np.clip(0.5 + 0.5 * (self.field - d) / k, 0, 1)
        self.field = self.field * (1 - h) + d * h - k * h * (1 - h)
        self.muscles.append((measure, bone))

    def carve(self, measure, k=0.006):
        d = -measure(self.at).astype(np.float32)
        h = np.clip(0.5 - 0.5 * (self.field - d) / k, 0, 1)
        self.field = self.field * (1 - h) + d * h + k * h * (1 - h)

    def cone(self, bone, a, b, ra, rb, wide=1.0, k=0.03, cut=False):
        a, b = np.array(a, float), np.array(b, float)
        squeeze = np.array([1 / wide, 1, 1])
        d = (b - a) * squeeze
        def measure(p):
            q = (p - a) * squeeze
            t = np.clip(q @ d / (d @ d), 0, 1)
            return (np.linalg.norm(q - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)) * min(1, wide)
        self.carve(measure) if cut else self.join(measure, bone, k)

    def ball(self, bone, at, size, k=0.03, tilt=0.0, cut=False):
        """An ellipsoid; `tilt` turns it in the side view, in degrees."""
        c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
        turn, at, size = np.array([[1, 0, 0], [0, c, s], [0, -s, c]]), np.array(at, float), np.array(size, float)
        def measure(p):
            q = (p - at) @ turn.T
            near, steep = np.linalg.norm(q / size, axis=-1), np.linalg.norm(q / size ** 2, axis=-1)
            return near * (near - 1) / np.maximum(steep, 1e-5)
        self.carve(measure, 0.004) if cut else self.join(measure, bone, k)

    def skin(self, forward, up):
        """How far out the surface is at a place seen from the side."""
        j, k = (int(np.clip(round((v - a[0]) / CELL), 0, len(a) - 1)) for v, a in zip((forward, up), self.axes[1:]))
        line = self.field[:, j, k]
        inside = np.flatnonzero(line < 0)
        if not len(inside):
            raise ValueError(f"nothing at {forward}, {up}")
        i = inside[-1]
        return self.axes[0][i] + CELL * line[i] / (line[i] - line[min(i + 1, len(line) - 1)] - 1e-9)

    def swell(self, bone, at, size, tilt=0.0, rise=0.012, k=0.008):
        """A muscle that shows under the skin: `at` and `size` are (forward, up), `tilt` the way its fibres run."""
        thick = 0.05
        self.ball(bone, (self.skin(*at) - thick + rise, *at), (thick, *size), k, tilt)

    def groove(self, line, deep=0.006, wide=0.02, k=0.014):
        """A furrow between two muscles along points (forward, up), deepest halfway and gone at both ends."""
        line = np.array(line, float)
        at = np.linspace(0, len(line) - 1, 9)
        line = np.stack([np.interp(at, range(len(line)), line[:, n]) for n in (0, 1)], 1)
        deep = deep - (deep + k * 0.6) * (1 - np.sin(np.linspace(0, math.pi, len(line)))) ** 2
        points = [np.array((self.skin(*p) + wide - d, *p)) for p, d in zip(line, deep)]
        def measure(p):
            near = np.inf
            for a, b in zip(points, points[1:]):
                d = b - a
                t = np.clip((p - a) @ d / (d @ d), 0, 1)
                near = np.minimum(near, np.linalg.norm(p - a - t[..., None] * d, axis=-1))
            return near - wide
        self.carve(measure, k)

    def loft(self, bones, stations, narrow=lambda s: 0.0, place=None, k=0.02, power=2.2):
        """A body through cross sections (along, top, bottom, half width). `bones` is a list of (bone, where its share
        ends); `place` maps points to (x, along, height)."""
        s = np.array(stations, float)
        top, bottom, wide = (PchipInterpolator(s[:, 0], s[:, i]) for i in (1, 2, 3))
        def measure(p):
            q = place(p) if place else p
            along = np.clip(q[..., 1], s[0, 0], s[-1, 0])
            t, b, w = top(along), bottom(along), wide(along)
            middle, half = (t + b) / 2, (t - b) / 2
            v = (q[..., 2] - middle) / half
            w = w * (1 - narrow(along) * np.clip(v, 0, 1.2) ** 2)
            r = (np.abs(q[..., 0] / w) ** power + np.abs(v) ** power) ** (1 / power)
            return np.hypot((r - 1) * np.minimum(w, half) * (r > 1), q[..., 1] - along) + np.minimum(r - 1, 0) * np.minimum(w, half)
        self.join(measure, (bones, place), k)

    def mesh(self, name, rounds=3):
        verts, faces, _, _ = marching_cubes(self.field, 0.0, spacing=(CELL,) * 3)
        verts = verts + self.low
        # The other half is a mirror image; the seam is where x is 0.
        keep = (verts[faces][:, :, 0] > -1e-6).all(1)
        verts[:, 0] = np.maximum(verts[:, 0], 0)
        faces = faces[keep]
        used = np.unique(faces); index = np.full(len(verts), -1); index[used] = np.arange(len(used))
        verts, faces = verts[used], index[faces]
        seam = verts[:, 0] < CELL * 0.6
        verts[seam, 0] = 0
        twin = np.where(seam, np.arange(len(verts)), np.cumsum(~seam) - 1 + len(verts))
        both = np.vstack([verts, verts[~seam] * [-1, 1, 1]])
        faces = np.vstack([faces, twin[faces][:, ::-1]])
        made = new_object(name, out(both), [tuple(map(int, f)) for f in faces])
        made.data.validate()
        bpy.context.view_layer.objects.active = made
        # Marching cubes leaves slivers; even quads shade better.
        m = made.modifiers.new("even", "REMESH")
        m.mode, m.voxel_size, m.use_smooth_shade = "VOXEL", CELL * 1.05, True
        bpy.ops.object.modifier_apply(modifier="even")
        relax(made, rounds, 0.5)
        return made

    def weights(self, points, soft=0.016):
        """Bones per point, from the muscles nearest to it."""
        half = points * [1, 1, 1]
        side = np.where(half[:, 0] >= 0, "l", "r")
        half[:, 0] = np.abs(half[:, 0])
        total = {}
        def add(bone, w):
            total[bone] = total.get(bone, 0) + w
        for measure, bone in self.muscles:
            near = np.exp(-np.maximum(measure(half), 0) / soft)
            if isinstance(bone, tuple):
                bones, place = bone
                along = (place(half) if place else half)[:, 1]
                rest = np.ones(len(half))
                for name, end, blend in bones:
                    share = rest * (1 - smoothstep(end - blend, end + blend, along)) if end is not None else rest
                    add(name, near * share)
                    rest = rest - share
            elif bone.endswith("_"):
                for s in "lr":
                    add(bone + s, near * np.where(side == s, 1, 0.0))
            else:
                add(bone, near)
        names = list(total)
        w = np.array([total[n] for n in names])
        w[w < w.max(0) * 0.04] = 0
        return dict(zip(names, w / w.sum(0)))


def skeleton(name, bones):
    """`bones`: name -> (parent, head, tail) in (x, forward, up); names that end in `_` are made for both sides."""
    data = bpy.data.armatures.new(name)
    rig = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for key, (parent, head, tail) in bones.items():
        for side in ("l", "r") if key.endswith("_") else ("",):
            flip = [-1 if side == "r" else 1, 1, 1]
            bone = data.edit_bones.new(key + side)
            bone.head, bone.tail = Vector(out(np.array(head) * flip)), Vector(out(np.array(tail) * flip))
            if parent:
                bone.parent = data.edit_bones[parent + side if parent.endswith("_") else parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def dress(ob, rig, weights):
    weigh(ob, weights)
    ob.parent = rig
    ob.modifiers.new("rig", "ARMATURE").object = rig
    return ob


def stiff(ob, rig, bone):
    return dress(ob, rig, {bone: np.ones(len(ob.data.vertices))})


def coat(name, color, points=(0.012, 0.009, 0.008), dapple=0.0, gloss=0.62, white=None):
    """Short hair. The attribute `dark` holds where mane, muzzle and legs turn to the colour of the `points`."""
    m = Mix(name)
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(3.5, 4), 0.35, 0.7), 0.5), color, tuple(c * 0.62 for c in color))
    if dapple:
        # Pale spots in a darker net, uneven, soft, and fading out towards neck and belly.
        push, bent = m.tree.nodes.new("ShaderNodeVectorMath"), m.tree.nodes.new("ShaderNodeVectorMath")
        push.operation, push.inputs["Scale"].default_value = "SCALE", 0.07
        m.tree.links.new(m.node("ShaderNodeTexNoise", Vector=m.place(), Scale=9.0, Detail=2.0).outputs[1], push.inputs[0])
        m.tree.links.new(m.place(), bent.inputs[0])
        m.tree.links.new(push.outputs[0], bent.inputs[1])
        spot = m.node("ShaderNodeTexVoronoi", Vector=bent.outputs[0], Scale=14.0)
        spot.feature = "SMOOTH_F1"
        some = m.math("MULTIPLY", m.ramp(m.noise(2.2, 2), 0.38, 0.62), dapple)
        tone = m.blend(m.math("MULTIPLY", some, 0.45), tone, tuple(c * 0.6 for c in color))
        tone = m.blend(m.math("MULTIPLY", m.ramp(spot.outputs[0], 0.5, 0.12), some), tone, tuple(min(1, c * 1.45) for c in color))
    tone = m.blend(m.attribute("dark"), tone, points)
    if white:
        tone = m.blend(m.attribute("white"), tone, white)
    hair = m.node("ShaderNodeMapping", Vector=m.place(), Scale=(300, 55, 130)).outputs[0]
    strands = m.noise(1, 3, hair, 0.6)
    tone = m.blend(m.math("MULTIPLY", strands, 0.25), tone, (0.0, 0.0, 0.0))
    m.shader.inputs["Sheen Weight"].default_value = 0.12
    m.shader.inputs["Sheen Roughness"].default_value = 0.35
    m.shader.inputs["Specular IOR Level"].default_value = 0.22
    return m.done(m.dusty(tone, 0.25), m.math("ADD", gloss - 0.02, m.math("MULTIPLY", strands, 0.2)), 0.0, m.bump(strands, 0.3, 0.003, m.bump(m.noise(22, 5), 0.22, 0.012)))


def strands(name, paths, material, width=0.0035, normal=(0.31, 0.2, 0.93)):
    """Ribbons of hair: `paths` has (strand, step, xyz), `normal` is where their flat side looks."""
    count, steps, _ = paths.shape
    way = np.gradient(paths, axis=1)
    side = np.cross(way, np.asarray(normal))
    side /= np.linalg.norm(side, axis=-1, keepdims=True).clip(1e-6)
    thin = width * (1 - np.linspace(0, 1, steps) ** 2 * 0.75)[None, :, None]
    verts = np.stack([paths - side * thin, paths + side * thin], 2).reshape(-1, 3)
    faces = [(b + 2 * i, b + 2 * i + 1, b + 2 * i + 3, b + 2 * i + 2) for s in range(count) for b in (s * steps * 2,) for i in range(steps - 1)]
    made = new_object(name, verts, faces)
    finish(made, material, 0)
    return made


def hair(name, color, gloss=0.42):
    m = Mix(name)
    tone = m.blend(m.noise(40, 3), color, tuple(min(1, c * 2.2 + 0.004) for c in color))
    return m.done(tone, gloss)


# ── The horse ──

POLL, NOSE = np.array([0, 1.02, 1.885]), np.array([0, 1.375, 1.43])
ALONG = (NOSE - POLL) / np.linalg.norm(NOSE - POLL)
ABOVE = np.array([0, -ALONG[2], ALONG[1]])


def head_place(p):
    q = p - POLL
    return np.stack([p[..., 0], q @ ALONG, q @ ABOVE], -1)


def on_head(x, along, above):
    return np.array([x, 0, 0]) + POLL + ALONG * along + ABOVE * above


HORSE = {
    "pelvis": (None, (0, -0.35, 1.3), (0, -0.7, 1.3)),
    "spine": ("pelvis", (0, -0.35, 1.3), (0, 0.05, 1.27)),
    "chest": ("spine", (0, 0.05, 1.27), (0, 0.5, 1.25)),
    "neck_1": ("chest", (0, 0.5, 1.28), (0, 0.76, 1.55)),
    "neck_2": ("neck_1", (0, 0.76, 1.55), (0, 1.0, 1.82)),
    "head": ("neck_2", (0, 1.0, 1.84), (0, 1.38, 1.4)),
    "scapula_": ("chest", (0.12, 0.34, 1.38), (0.15, 0.62, 1.06)),
    "humerus_": ("scapula_", (0.15, 0.62, 1.06), (0.145, 0.4, 0.88)),
    "radius_": ("humerus_", (0.145, 0.4, 0.88), (0.13, 0.43, 0.46)),
    "cannon_": ("radius_", (0.13, 0.43, 0.46), (0.13, 0.41, 0.165)),
    "pastern_": ("cannon_", (0.13, 0.41, 0.165), (0.13, 0.465, 0.06)),
    "hoof_": ("pastern_", (0.13, 0.465, 0.06), (0.13, 0.52, 0.01)),
    "femur_": ("pelvis", (0.13, -0.52, 1.17), (0.155, -0.34, 0.9)),
    "tibia_": ("femur_", (0.155, -0.34, 0.9), (0.135, -0.68, 0.545)),
    "shank_": ("tibia_", (0.135, -0.68, 0.545), (0.135, -0.65, 0.165)),
    "ankle_": ("shank_", (0.135, -0.65, 0.165), (0.135, -0.595, 0.06)),
    "toe_": ("ankle_", (0.135, -0.595, 0.06), (0.135, -0.54, 0.01)),
    "tail_1": ("pelvis", (0, -0.77, 1.4), (0, -0.9, 1.22)),
    "tail_2": ("tail_1", (0, -0.9, 1.22), (0, -0.93, 0.9)),
    "tail_3": ("tail_2", (0, -0.93, 0.9), (0, -0.92, 0.55)),
}


def horse_flesh():
    f = Flesh((-0.98, -0.02), (1.5, 2.0, 0.42))
    f.loft([("pelvis", -0.34, 0.13), ("spine", 0.02, 0.15), ("chest", None, 0)], [
        (-0.82, 1.33, 1.16, 0.06), (-0.76, 1.42, 1.06, 0.14), (-0.62, 1.475, 1.0, 0.215), (-0.47, 1.497, 0.965, 0.24), (-0.32, 1.475, 0.915, 0.238), (-0.15, 1.44, 0.872, 0.256),
        (0.0, 1.425, 0.835, 0.264), (0.15, 1.44, 0.805, 0.255), (0.28, 1.485, 0.79, 0.23), (0.38, 1.507, 0.795, 0.205), (0.5, 1.48, 0.84, 0.185), (0.6, 1.42, 0.91, 0.165), (0.68, 1.33, 0.985, 0.12), (0.73, 1.24, 1.05, 0.06)],
        narrow=lambda s: 0.16 + 0.4 * np.exp(-((s - 0.38) / 0.14) ** 2))
    # Neck: deep and flat from the side, with a crest.
    f.cone("neck_1", (0, 0.46, 1.2), (0, 0.76, 1.53), 0.25, 0.165, 0.5, 0.07)
    f.cone("neck_2", (0, 0.76, 1.53), (0, 1.0, 1.79), 0.165, 0.108, 0.56, 0.04)
    f.cone("neck_1", (0, 0.38, 1.47), (0, 0.72, 1.735), 0.055, 0.05, 0.62, 0.07)
    f.cone("neck_2", (0, 0.72, 1.735), (0, 0.98, 1.895), 0.05, 0.045, 0.62, 0.05)
    f.cone("neck_1", (0.052, 0.66, 1.16), (0.048, 0.82, 1.42), 0.045, 0.034, 1, 0.035)
    f.cone("neck_2", (0.048, 0.82, 1.42), (0.05, 0.99, 1.7), 0.034, 0.03, 1, 0.03)
    f.cone("neck_1", (0.07, 0.5, 1.32), (0.066, 0.8, 1.58), 0.06, 0.045, 0.7, 0.04)
    # Shoulder and foreleg.
    f.cone("scapula_", (0.112, 0.34, 1.38), (0.145, 0.59, 1.1), 0.085, 0.095, 0.6, 0.06)
    f.cone("scapula_", (0.135, 0.45, 1.34), (0.16, 0.6, 1.12), 0.03, 0.035, 0.8, 0.05)
    f.ball("humerus_", (0.165, 0.43, 1.0), (0.062, 0.15, 0.1), 0.03, 30)
    f.ball("humerus_", (0.145, 0.585, 1.05), (0.062, 0.08, 0.09), 0.05)
    f.ball("chest", (0.062, 0.6, 1.07), (0.07, 0.085, 0.12), 0.07)
    f.cone("chest", (0.06, 0.6, 1.02), (0.055, 0.46, 0.86), 0.075, 0.06, 1, 0.07)
    f.cone("radius_", (0.147, 0.405, 0.9), (0.13, 0.43, 0.52), 0.078, 0.04, 0.82, 0.03)
    f.ball("radius_", (0.15, 0.435, 0.78), (0.05, 0.062, 0.125), 0.02, -4)
    f.ball("radius_", (0.148, 0.375, 0.8), (0.042, 0.05, 0.11), 0.02, 6)
    f.ball("cannon_", (0.13, 0.437, 0.465), (0.037, 0.04, 0.056), 0.02)
    f.ball("cannon_", (0.13, 0.397, 0.475), (0.022, 0.024, 0.03), 0.015)
    f.cone("cannon_", (0.13, 0.43, 0.43), (0.13, 0.415, 0.19), 0.0265, 0.0255, 0.9, 0.015)
    f.cone("cannon_", (0.13, 0.392, 0.43), (0.13, 0.38, 0.19), 0.0165, 0.018, 0.9, 0.008)
    f.ball("pastern_", (0.13, 0.404, 0.163), (0.032, 0.04, 0.036), 0.016)
    f.cone("pastern_", (0.13, 0.418, 0.145), (0.13, 0.465, 0.07), 0.0275, 0.037, 1, 0.014)
    # Hindquarter.
    f.ball("pelvis", (0.11, -0.54, 1.28), (0.13, 0.225, 0.19), 0.05, 12)
    f.cone("femur_", (0.125, -0.42, 1.2), (0.155, -0.335, 0.91), 0.145, 0.082, 0.62, 0.05)
    f.cone("femur_", (0.115, -0.685, 1.24), (0.138, -0.57, 0.84), 0.1, 0.07, 0.72, 0.06)
    f.ball("femur_", (0.135, -0.5, 0.98), (0.07, 0.15, 0.17), 0.06)
    f.ball("femur_", (0.152, -0.315, 0.9), (0.042, 0.05, 0.055), 0.02)
    f.cone("tibia_", (0.15, -0.39, 0.9), (0.135, -0.655, 0.575), 0.1, 0.036, 0.62, 0.04)
    f.ball("tibia_", (0.158, -0.47, 0.8), (0.042, 0.06, 0.12), 0.02, -40)
    f.cone("tibia_", (0.135, -0.6, 0.78), (0.135, -0.718, 0.59), 0.026, 0.017, 0.9, 0.02)
    f.cone("tibia_", (0.135, -0.57, 0.76), (0.135, -0.69, 0.585), 0.05, 0.03, 0.3, 0.02)
    f.ball("shank_", (0.135, -0.675, 0.535), (0.037, 0.048, 0.062), 0.02)
    f.ball("shank_", (0.135, -0.722, 0.58), (0.019, 0.024, 0.032), 0.014)
    f.cone("shank_", (0.135, -0.665, 0.5), (0.135, -0.645, 0.19), 0.029, 0.0265, 0.9, 0.015)
    f.cone("shank_", (0.135, -0.707, 0.5), (0.135, -0.683, 0.19), 0.0175, 0.0185, 0.9, 0.008)
    f.ball("ankle_", (0.135, -0.655, 0.163), (0.033, 0.041, 0.037), 0.016)
    f.cone("ankle_", (0.135, -0.642, 0.145), (0.135, -0.593, 0.07), 0.028, 0.037, 1, 0.014)
    # What works under the skin: shoulder, upper arm, haunch and thigh, and the furrows between.
    f.swell("scapula_", (0.455, 1.285), (0.175, 0.046), -54, 0.011, 0.02)
    f.swell("scapula_", (0.53, 1.345), (0.15, 0.036), -56, 0.009, 0.02)
    f.swell("humerus_", (0.365, 1.09), (0.165, 0.075), -72, 0.016)
    f.swell("humerus_", (0.475, 1.02), (0.105, 0.045), 46, 0.014)
    f.swell("humerus_", (0.585, 1.09), (0.07, 0.05), 20, 0.01)
    f.swell("pelvis", (-0.52, 1.3), (0.2, 0.075), 6, 0.005, 0.02)
    f.swell("pelvis", (-0.345, 1.33), (0.055, 0.06), 30, 0.005, 0.04)
    f.swell("femur_", (-0.36, 1.12), (0.19, 0.05), 84, 0.01)
    f.swell("femur_", (-0.53, 1.1), (0.25, 0.078), -60, 0.014)
    f.swell("femur_", (-0.685, 1.09), (0.26, 0.045), -73, 0.014)
    f.swell("tibia_", (-0.455, 0.8), (0.12, 0.03), 50, 0.008)
    f.swell("neck_1", (0.66, 1.5), (0.2, 0.05), 52, 0.01)
    f.groove([(0.6, 1.16), (0.83, 1.45), (0.99, 1.69)], 0.009)
    f.groove([(-0.735, 1.27), (-0.655, 1.07), (-0.585, 0.88)], 0.008, 0.016)
    f.groove([(0.3, 1.33), (0.285, 1.15), (0.33, 0.98)], 0.008)
    # Ribs, the hollow of the flank and the line where the belly is drawn up.
    for n in range(6):
        at = 0.02 - 0.058 * n
        f.groove([(at, 1.3 - 0.008 * n), (at - 0.035, 1.14), (at - 0.02, 0.98 + 0.012 * n)], -0.0025, 0.022, 0.016)
    f.groove([(-0.25, 1.26), (-0.27, 1.14)], 0.016, 0.06, 0.05)
    f.groove([(0.12, 0.9), (-0.1, 0.93), (-0.29, 1.03)], 0.005, 0.03, 0.03)
    # Head.
    f.loft([("head", None, 0)], [(-0.03, 0.02, -0.06, 0.04), (0.02, 0.05, -0.11, 0.072), (0.1, 0.066, -0.17, 0.088), (0.18, 0.064, -0.19, 0.09), (0.26, 0.05, -0.172, 0.075), (0.34, 0.036, -0.128, 0.057), (0.42, 0.028, -0.1, 0.048),
        (0.5, 0.026, -0.088, 0.048), (0.555, 0.02, -0.084, 0.05), (0.595, 0.002, -0.074, 0.041), (0.62, -0.022, -0.055, 0.02)], place=head_place, k=0.03, power=2.5)
    h = lambda x, a, v: tuple(on_head(x, a, v))
    tilt = math.degrees(math.atan2(ALONG[2], ALONG[1]))
    f.ball("head", h(0.056, 0.155, -0.098), (0.04, 0.095, 0.08), 0.015, tilt)
    f.cone("head", h(0.07, 0.21, -0.015), h(0.048, 0.37, -0.02), 0.014, 0.01, 1, 0.014)
    f.ball("head", h(0.079, 0.165, 0.03), (0.021, 0.042, 0.02), 0.012, tilt - 8)
    f.ball("head", h(0.079, 0.17, -0.004), (0.016, 0.034, 0.01), 0.01, tilt)
    f.ball("head", h(0.033, 0.56, 0.0), (0.021, 0.034, 0.025), 0.012, tilt + 20)
    f.ball("head", h(0.0, 0.55, -0.084), (0.028, 0.034, 0.016), 0.02, tilt)
    f.ball(None, h(0.046, 0.575, 0.002), (0.016, 0.023, 0.013), tilt=tilt + 38, cut=True)
    f.ball(None, h(0.09, 0.168, 0.013), (0.022, 0.024, 0.0155), tilt=tilt, cut=True)
    f.cone(None, h(0.055, 0.49, -0.066), h(0.03, 0.615, -0.05), 0.0028, 0.0028, cut=True)
    return f


def leaf(name, root, tip, wide, cup, material):
    """An ear: a curled leaf, open to the front and the side."""
    root, tip = np.array(root, float), np.array(tip, float)
    way = tip - root
    side_ = np.cross(way, [0, 1, 0.3]); side_ /= np.linalg.norm(side_)
    front = np.cross(side_, way); front /= np.linalg.norm(front)
    rows, cols, verts = 16, 15, []
    for i in range(rows):
        t = 0.97 * i / (rows - 1)
        w = wide * (0.42 + 1.0 * t) * (1 - t) ** 0.55 * 1.35 if t > 0.25 else wide * (0.55 + 0.9 * t)
        for j in range(cols):
            a = (j / (cols - 1) - 0.5) * math.radians(250 - 120 * t)
            verts.append(root + way * t + side_ * math.sin(a) * w + front * (-math.cos(a) * w * cup + 0.012 * t * t))
    made = new_object(name, out(verts), [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    return finish(made, material, 0.004)


def foot(at, long, wide, high, material, name="hoof", slope=0.55):
    """A hoof: wider at the ground, leaning forward."""
    n, rings, verts = 32, 7, []
    for i in range(rings):
        t = i / (rings - 1)
        for j in range(n):
            a = 2 * math.pi * j / n
            k = 0.78 + 0.22 * t
            heel = 0.86 if math.cos(a) < -0.5 else 1
            verts.append((at[0] + math.sin(a) * wide * k, at[1] + math.cos(a) * long * k * heel + (t - 0.5) * high * slope, high * (1 - t) + 0.004 * (1 - t) * math.cos(a)))
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(rings - 1) for j in range(n)] + [tuple(range(n)), tuple(range((rings - 1) * n, rings * n))]
    return finish(new_object(name, out(verts), faces), material, 0)


def mane(tree, rng, line, count, long, lean, material, name="mane"):
    """Hair from the crest, falling to one side over the neck."""
    ts = rng.uniform(0, 1, count)
    steps, paths = 14, np.zeros((count, 14, 3))
    for s, t in enumerate(ts):
        p = np.array([np.interp(t, np.linspace(0, 1, len(line)), [q[i] for q in line]) for i in range(3)]) + [rng.normal(0, 0.006), 0, 0]
        size = long * rng.uniform(0.65, 1.1) * (0.6 + 0.4 * math.sin(math.pi * min(1, t * 1.3 + 0.1)))
        top = tree.ray_cast(Vector(out([0, p[1], p[2] + 1])), Vector((0, 0, -1)))
        p[2] = top[0].z - 0.004
        # A few fall to the wrong side.
        way = np.array([lean * rng.uniform(0.4, 1.0) * (1 if rng.uniform() < 0.9 else -1), rng.normal(-0.04, 0.12), 0.35])
        speed = size / (steps - 1)
        for i in range(steps):
            paths[s, i] = out(p)
            way = way + [0, -0.01, -0.34]
            way /= np.linalg.norm(way)
            p = p + way * speed
            # Lies on the neck.
            hit = tree.find_nearest(Vector(out(p)))
            if hit[0] is not None:
                away = Vector(out(p)) - hit[0]
                # It clings: hair hardly stands off.
                if away.dot(hit[1]) < 0.009 or away.length > 0.022:
                    p = out(np.array(hit[0] + hit[1] * rng.uniform(0.006, 0.016)))
                    flat = out(np.array(hit[1]))
                    way = way - flat * min(0, way @ flat)
    return strands(name, paths, material)


def tail(rng, root, count, long, material, droop=0.9):
    steps, paths = 18, np.zeros((count, 18, 3))
    for s in range(count):
        a, r = rng.uniform(0, 2 * math.pi), rng.uniform(0, 0.024)
        p = np.array(root) + [math.cos(a) * r, 0.0, math.sin(a) * r - rng.uniform(0, 0.1)]
        size = long * rng.uniform(0.6, 1.0)
        way = np.array([rng.normal(0, 0.1), -1.0, 0.1 + rng.normal(0, 0.06)])
        for i in range(steps):
            paths[s, i] = out(p)
            way = way + [0, 0.05 * (i > 3), -0.36 * droop]
            way[0] += rng.normal(0, 0.02)
            way /= np.linalg.norm(way)
            p = p + way * size / (steps - 1)
    return strands("tail", paths, material, 0.004)


COATS = {
    "bay": ((0.13, 0.045, 0.016), (0.012, 0.009, 0.008), 0.0), "chestnut": ((0.17, 0.06, 0.022), (0.15, 0.055, 0.022), 0.0), "black": ((0.014, 0.012, 0.012), (0.008, 0.007, 0.007), 0.0),
    "grey": ((0.36, 0.35, 0.34), (0.08, 0.078, 0.078), 0.7), "white": ((0.62, 0.58, 0.52), (0.3, 0.26, 0.23), 0.0), "dun": ((0.3, 0.19, 0.09), (0.03, 0.02, 0.014), 0.0),
}


def horse(color="bay", seed=1, blaze=0.5):
    """Returns (rig, parts, flesh); the first part is the body."""
    rng = np.random.default_rng(seed)
    flesh = horse_flesh()
    body = flesh.mesh("horse")
    rig = skeleton("horse.rig", HORSE)
    co = out(coordinates(body.data))
    weights = flesh.weights(co)
    main, points, dapple = COATS[color]
    h = head_place(co)
    legs = smoothstep(0.62, 0.36, co[:, 2] + 0.06 * np.sin(co[:, 1] * 40))
    muzzle = smoothstep(0.44, 0.56, h[:, 1]) * (co[:, 2] > 1.2)
    crest = smoothstep(0.03, 0.0, np.abs(co[:, 0])) * (co[:, 2] > 1.5) * (co[:, 1] > 0.4) * 0.6
    eye = np.exp(-(((h[:, 1] - 0.17) / 0.04) ** 2 + ((h[:, 2] - 0.013) / 0.028) ** 2)) * (co[:, 2] > 1.5) * (np.abs(co[:, 0]) > 0.05)
    attribute(body, "dark", np.clip(np.maximum.reduce([legs * 0.92, muzzle * 0.85, crest, eye * 0.95]), 0, 1))
    stripe = smoothstep(0.024, 0.014, np.abs(co[:, 0] + 0.006 * np.sin(h[:, 1] * 22))) * smoothstep(0.06, 0.12, h[:, 1]) * smoothstep(0.52, 0.44, h[:, 1]) * (h[:, 2] > 0) * (co[:, 2] > 1.3)
    sock = smoothstep(0.24, 0.2, co[:, 2] + 0.01 * np.sin(co[:, 1] * 90)) * (co[:, 0] > 0) * (co[:, 1] < 0)
    attribute(body, "white", np.clip(stripe * (blaze > 0) + sock * (blaze > 0.4), 0, 1))
    skin = coat(f"coat.{color}", main, points, dapple, white=(0.6, 0.55, 0.48))
    finish(body, skin, 0)
    dress(body, rig, weights)
    horn, dark = Mix("horn"), hair(f"mane.{color}", points if color not in ("grey", "white") else (0.3, 0.28, 0.26))
    horn = horn.done((0.045, 0.034, 0.027), 0.45)
    wet = Mix("eye.horse").done((0.01, 0.006, 0.004), 0.04)
    parts = [body]
    for s, k in (("l", 1), ("r", -1)):
        ear = leaf("ear", on_head(0.042 * k, 0.005, 0.045), on_head(0.056 * k, -0.095, 0.1), 0.027, 0.75, skin)
        parts.append(stiff(ear, rig, "head"))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.0215, location=tuple(out(on_head(0.071 * k, 0.168, 0.013))))
        bpy.ops.object.transform_apply()
        parts.append(stiff(finish(bpy.context.object, wet, 0), rig, "head"))
        parts.append(stiff(foot((0.13 * k, 0.482), 0.06, 0.054, 0.078, horn), rig, f"hoof_{s}"))
        parts.append(stiff(foot((0.135 * k, -0.575), 0.057, 0.05, 0.078, horn), rig, f"toe_{s}"))
    from cloth import under
    tree = under([body])
    crest_line = [(0, 0.42, 1.515), (0, 0.55, 1.6), (0, 0.74, 1.755), (0, 0.88, 1.865), (0, 0.99, 1.925), (0, 1.04, 1.94)]
    hairs = mane(tree, rng, crest_line, 1700, 0.3, -0.6, dark)
    at = out(coordinates(hairs.data))
    up = smoothstep(0.66, 0.86, at[:, 1] + (1.7 - at[:, 2]).clip(0) * 0.6)
    top = smoothstep(0.95, 1.0, at[:, 1] + (1.9 - at[:, 2]).clip(0) * 0.5)
    parts.append(dress(hairs, rig, {"neck_1": 1 - up, "neck_2": up * (1 - top * 0.5), "head": up * top * 0.5}))
    lock = mane(tree, rng, [(0, 1.02, 1.945), (0, 1.06, 1.93)], 160, 0.24, 0.0, dark, "forelock")
    parts.append(stiff(lock, rig, "head"))
    brush = tail(rng, (0, -0.79, 1.4), 900, 1.05, dark)
    at = out(coordinates(brush.data))
    a, b = smoothstep(1.3, 1.1, at[:, 2]), smoothstep(0.95, 0.75, at[:, 2])
    parts.append(dress(brush, rig, {"tail_1": 1 - a, "tail_2": a * (1 - b), "tail_3": a * b}))
    return rig, parts, flesh


# ── The camel ──

MUZZLE, NAPE = np.array([0, 2.0, 2.0]), np.array([0, 1.56, 2.13])
CAMEL = {
    "pelvis": (None, (0, -0.35, 1.5), (0, -0.7, 1.45)),
    "spine": ("pelvis", (0, -0.35, 1.5), (0, 0.05, 1.5)),
    "chest": ("spine", (0, 0.05, 1.5), (0, 0.5, 1.45)),
    "neck_1": ("chest", (0, 0.55, 1.5), (0, 1.05, 1.42)),
    "neck_2": ("neck_1", (0, 1.05, 1.42), (0, 1.5, 2.02)),
    "head": ("neck_2", (0, 1.5, 2.06), (0, 2.0, 1.98)),
    "scapula_": ("chest", (0.12, 0.3, 1.68), (0.17, 0.58, 1.38)),
    "humerus_": ("scapula_", (0.17, 0.58, 1.38), (0.17, 0.36, 1.16)),
    "radius_": ("humerus_", (0.17, 0.36, 1.16), (0.15, 0.4, 0.66)),
    "cannon_": ("radius_", (0.15, 0.4, 0.66), (0.15, 0.39, 0.17)),
    "pastern_": ("cannon_", (0.15, 0.39, 0.17), (0.15, 0.45, 0.05)),
    "hoof_": ("pastern_", (0.15, 0.45, 0.05), (0.15, 0.54, 0.01)),
    "femur_": ("pelvis", (0.14, -0.5, 1.45), (0.17, -0.34, 1.12)),
    "tibia_": ("femur_", (0.17, -0.34, 1.12), (0.15, -0.64, 0.7)),
    "shank_": ("tibia_", (0.15, -0.64, 0.7), (0.15, -0.6, 0.17)),
    "ankle_": ("shank_", (0.15, -0.6, 0.17), (0.15, -0.54, 0.05)),
    "toe_": ("ankle_", (0.15, -0.54, 0.05), (0.15, -0.45, 0.01)),
    "tail_1": ("pelvis", (0, -0.78, 1.5), (0, -0.86, 1.35)),
    "tail_2": ("tail_1", (0, -0.86, 1.35), (0, -0.88, 1.15)),
    "tail_3": ("tail_2", (0, -0.88, 1.15), (0, -0.88, 0.95)),
}


def camel_flesh():
    f = Flesh((-0.95, -0.02), (2.08, 2.3, 0.44))
    f.loft([("pelvis", -0.36, 0.13), ("spine", 0.02, 0.15), ("chest", None, 0)], [
        (-0.84, 1.5, 1.36, 0.05), (-0.74, 1.59, 1.27, 0.13), (-0.6, 1.66, 1.22, 0.19), (-0.42, 1.74, 1.19, 0.225), (-0.25, 1.9, 1.13, 0.265), (-0.08, 2.08, 1.075, 0.29),
        (0.08, 2.06, 1.04, 0.29), (0.24, 1.86, 1.02, 0.265), (0.4, 1.73, 1.04, 0.225), (0.54, 1.66, 1.12, 0.185), (0.66, 1.58, 1.2, 0.13), (0.73, 1.5, 1.28, 0.06)],
        narrow=lambda s: 0.25 + 0.5 * np.exp(-((s - 0.0) / 0.3) ** 2))
    # A neck that dips before it rises.
    line = [((0, 0.52, 1.44), 0.2), ((0, 0.8, 1.33), 0.145), ((0, 1.06, 1.36), 0.12), ((0, 1.28, 1.56), 0.105), ((0, 1.42, 1.82), 0.092), ((0, 1.53, 2.03), 0.085)]
    for (a, ra), (b, rb), bone in zip(line, line[1:], ("neck_1", "neck_1", "neck_2", "neck_2", "neck_2")):
        f.cone(bone, a, b, ra, rb, 0.66, 0.06)
    # Forelegs.
    f.cone("scapula_", (0.125, 0.3, 1.62), (0.155, 0.56, 1.36), 0.085, 0.095, 0.6, 0.06)
    f.ball("humerus_", (0.165, 0.42, 1.28), (0.065, 0.15, 0.11), 0.05, 30)
    f.cone("radius_", (0.168, 0.375, 1.18), (0.15, 0.4, 0.74), 0.098, 0.054, 0.85, 0.045)
    f.ball("radius_", (0.17, 0.4, 1.02), (0.055, 0.07, 0.15), 0.03)
    f.ball("cannon_", (0.15, 0.412, 0.67), (0.062, 0.066, 0.085), 0.02)
    f.cone("cannon_", (0.15, 0.408, 0.62), (0.15, 0.4, 0.2), 0.038, 0.034, 1, 0.015)
    f.cone("cannon_", (0.15, 0.368, 0.6), (0.15, 0.366, 0.2), 0.02, 0.022, 1, 0.012)
    f.ball("pastern_", (0.15, 0.388, 0.175), (0.053, 0.06, 0.058), 0.018)
    f.cone("pastern_", (0.15, 0.4, 0.15), (0.15, 0.45, 0.06), 0.043, 0.056, 1, 0.02)
    # Hind legs.
    f.ball("pelvis", (0.1, -0.52, 1.44), (0.115, 0.2, 0.17), 0.06, 15)
    f.cone("femur_", (0.125, -0.47, 1.45), (0.165, -0.345, 1.13), 0.13, 0.08, 0.66, 0.06)
    f.cone("femur_", (0.115, -0.64, 1.42), (0.15, -0.52, 1.05), 0.085, 0.06, 0.75, 0.06)
    f.ball("femur_", (0.166, -0.33, 1.12), (0.046, 0.055, 0.06), 0.03)
    f.cone("tibia_", (0.165, -0.38, 1.12), (0.15, -0.62, 0.74), 0.096, 0.05, 0.72, 0.04)
    f.cone("tibia_", (0.15, -0.56, 0.96), (0.15, -0.685, 0.755), 0.03, 0.023, 1, 0.02)
    f.ball("shank_", (0.15, -0.635, 0.7), (0.054, 0.068, 0.085), 0.02)
    f.cone("shank_", (0.15, -0.61, 0.66), (0.15, -0.588, 0.2), 0.039, 0.035, 1, 0.015)
    f.cone("shank_", (0.15, -0.655, 0.66), (0.15, -0.622, 0.2), 0.021, 0.022, 1, 0.012)
    f.ball("ankle_", (0.15, -0.6, 0.175), (0.053, 0.06, 0.058), 0.018)
    f.cone("ankle_", (0.15, -0.59, 0.15), (0.15, -0.54, 0.06), 0.043, 0.056, 1, 0.02)
    # Broad soft feet with two toes.
    for bone, x, at in (("hoof_", 0.15, 0.47), ("toe_", 0.15, -0.52)):
        f.ball(bone, (x, at, 0.034), (0.096, 0.122, 0.044), 0.02)
        for k in (-1, 1):
            f.ball(bone, (x + 0.033 * k, at + 0.085, 0.028), (0.044, 0.05, 0.032), 0.012)
    # What works under the skin, as on the horse but leaner.
    f.swell("scapula_", (0.42, 1.5), (0.19, 0.06), -58, 0.006, 0.03)
    f.swell("scapula_", (0.51, 1.52), (0.15, 0.045), -58, 0.005, 0.03)
    f.swell("humerus_", (0.33, 1.34), (0.17, 0.075), -72, 0.014, 0.012)
    f.swell("humerus_", (0.46, 1.29), (0.11, 0.05), 46, 0.012, 0.012)
    f.swell("radius_", (0.42, 1.0), (0.15, 0.03), 84, 0.008)
    f.swell("femur_", (-0.36, 1.33), (0.17, 0.048), 82, 0.01, 0.012)
    f.swell("femur_", (-0.5, 1.33), (0.23, 0.07), -62, 0.013, 0.012)
    f.swell("femur_", (-0.63, 1.3), (0.22, 0.042), -74, 0.012, 0.012)
    f.swell("tibia_", (-0.44, 1.0), (0.14, 0.032), 52, 0.008)
    f.groove([(0.245, 1.56), (0.235, 1.38), (0.28, 1.2)], 0.008, 0.02, 0.02)
    f.groove([(-0.25, 1.5), (-0.27, 1.38)], 0.016, 0.06, 0.05)
    f.groove([(0.66, 1.36), (0.92, 1.29), (1.14, 1.4), (1.3, 1.62), (1.42, 1.86)], 0.008, 0.022, 0.02)
    # Folds where the long neck bends.
    for s, t in ((0.99, 1.42), (1.06, 1.45), (1.13, 1.5)):
        f.groove([(s, t), (s + 0.035, t - 0.1)], 0.001, 0.014, 0.012)
    # Head: a high brow, a long upper lip, half-closed eyes.
    f.loft([("head", None, 0)], [(1.5, 2.13, 1.98, 0.06), (1.56, 2.165, 1.95, 0.083), (1.64, 2.165, 1.925, 0.09), (1.72, 2.135, 1.915, 0.08), (1.8, 2.105, 1.915, 0.066), (1.88, 2.085, 1.91, 0.062), (1.95, 2.065, 1.905, 0.062), (2.0, 2.035, 1.91, 0.05), (2.03, 1.99, 1.93, 0.025)], k=0.03, power=2.4)
    f.ball("head", (0.05, 1.63, 1.985), (0.042, 0.085, 0.06), 0.02)
    f.ball("head", (0.082, 1.685, 2.115), (0.024, 0.045, 0.024), 0.012, -10)
    f.ball("head", (0.03, 1.985, 1.985), (0.03, 0.05, 0.05), 0.015, -20)
    f.ball("head", (0.0, 1.94, 1.905), (0.035, 0.07, 0.022), 0.015)
    f.ball(None, (0.085, 1.69, 2.085), (0.022, 0.026, 0.013), cut=True)
    f.ball(None, (0.044, 1.99, 2.02), (0.014, 0.027, 0.007), tilt=-35, cut=True)
    f.cone(None, (0.06, 1.88, 1.94), (0.03, 2.03, 1.948), 0.003, 0.003, cut=True)
    f.cone(None, (0.0, 2.05, 2.02), (0.0, 2.05, 1.95), 0.006, 0.006, cut=True)
    return f


def fleece(body, rng, shag, count, material):
    """Hair all over, longest where `shag` is 1 and none where it is 0. It lies backwards and down."""
    mesh = body.data
    co, normal = np.empty(len(mesh.vertices) * 3), np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", co); mesh.vertex_normals.foreach_get("vector", normal)
    co, normal = out(co.reshape(-1, 3)), out(normal.reshape(-1, 3))
    share = shag(co)
    at = rng.choice(len(co), count, p=share / share.sum())
    size = (0.028 + 0.055 * share[at] ** 1.5) * rng.uniform(0.6, 1.2, count)
    # Neighbours lean the same way, which makes locks.
    lean = np.stack([np.sin(co[at] @ w + p) for w, p in zip(rng.normal(0, 24, (3, 3)), rng.uniform(0, 6, 3))], 1)
    q, way = co[at] + rng.normal(0, 0.004, (count, 3)) - normal[at] * 0.002, normal[at] * 0.5 * share[at][:, None] + [0, -0.45, -0.35] + lean * (0.15 + 0.4 * share[at][:, None])
    line = []
    for _ in range(6):
        line.append(out(q))
        # Along the skin, not into it; short hair does not stand up either.
        rise = np.einsum("ij,ij->i", way, normal[at])
        way = way + normal[at] * (np.clip(rise, 0.08, 0.1 + share[at]) - rise)[:, None]
        way /= np.linalg.norm(way, axis=1, keepdims=True)
        q = q + way * size[:, None] / 6
        way = way + np.array([0, -0.1, -0.3]) * (0.3 + share[at][:, None])
    return strands("fleece", np.stack(line, 1), material, 0.003, out(normal[at] + rng.normal(0, 0.25, (count, 3)))[:, None])


def wool(tree, rng, points, count, long, material):
    """Shaggy tufts. `points` gives random places near the skin."""
    steps, paths = 8, []
    for p in points(rng, count):
        hit = tree.find_nearest(Vector(out(p)))
        root, normal = out(np.array(hit[0])), out(np.array(hit[1]))
        size, way = long * rng.uniform(0.5, 1.1), normal * 0.9 + rng.normal(0, 0.35, 3)
        line, q = [], root - normal * 0.003
        for _ in range(steps):
            line.append(out(q))
            way = way + [0, -0.06, -0.28]
            way /= np.linalg.norm(way)
            q = q + way * size / steps
        paths.append(line)
    return strands("wool", np.array(paths), material, 0.0022)


def camel(color="dun", seed=1, blaze=0):
    """Returns (rig, parts, flesh), with the same bones as the horse."""
    rng = np.random.default_rng(seed)
    flesh = camel_flesh()
    body = flesh.mesh("camel")
    rig = skeleton("camel.rig", CAMEL)
    co = out(coordinates(body.data))
    main = (0.36, 0.225, 0.115)
    eye = np.exp(-(((co[:, 1] - 1.69) / 0.035) ** 2 + ((co[:, 2] - 2.085) / 0.022) ** 2)) * (np.abs(co[:, 0]) > 0.05)
    hump = smoothstep(1.9, 2.1, co[:, 2]) * (np.abs(co[:, 1]) < 0.4)
    # Bare dark pads where it kneels, and paler legs and belly.
    pad = lambda f, z, size: np.exp(-((co[:, 1] - f) ** 2 + (co[:, 2] - z) ** 2) / size ** 2)
    knees = np.maximum.reduce([pad(0.455, 0.67, 0.045), pad(-0.33, 1.1, 0.05), pad(0.4, 1.03, 0.06) * (np.abs(co[:, 0]) < 0.08)])
    attribute(body, "dark", np.clip(np.maximum.reduce([eye * 0.9, hump * 0.25, knees * 0.9]), 0, 1))
    attribute(body, "white", 0.55 * np.maximum(smoothstep(1.0, 0.5, co[:, 2]), smoothstep(1.2, 1.05, co[:, 2]) * (np.abs(co[:, 1]) < 0.5)))
    skin = coat("coat.camel", main, (0.09, 0.05, 0.025), 0.0, 0.8, white=(0.46, 0.32, 0.19))
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    shaggy = hair("wool", (0.25, 0.155, 0.08), 0.85)
    wet = Mix("eye.camel").done((0.01, 0.006, 0.004), 0.05)
    parts = [body]
    for k in (1, -1):
        parts.append(stiff(leaf("ear", (0.062 * k, 1.565, 2.13), (0.1 * k, 1.5, 2.2), 0.021, 0.8, skin), rig, "head"))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=0.02, location=tuple(out((0.072 * k, 1.69, 2.084))))
        bpy.ops.object.transform_apply()
        parts.append(stiff(finish(bpy.context.object, wet, 0), rig, "head"))
    from cloth import under
    tree = under([body])
    def throat(rng, n):
        t = rng.uniform(0, 1, n)
        return np.stack([rng.normal(0, 0.03, n), 0.7 + 0.72 * t, 1.1 + 0.1 * t + 0.55 * t ** 2.5], 1)
    def shag(p):
        f, z = p[:, 1], p[:, 2]
        hump = smoothstep(1.7, 2.05, z) * smoothstep(0.62, 0.3, np.abs(f))
        shoulder = np.exp(-((f - 0.42) / 0.2) ** 2 - ((z - 1.5) / 0.16) ** 2) * 0.55
        neck = np.exp(-((f - 1.0) / 0.45) ** 2) * (f > 0.6) * 0.3 * smoothstep(1.62, 1.5, f)
        crown = np.exp(-((f - 1.57) / 0.06) ** 2) * smoothstep(2.09, 2.13, z) * 0.9
        body = 0.2 * smoothstep(0.95, 1.25, z) * smoothstep(0.8, 0.6, f)
        sleeve = 0.34 * smoothstep(0.72, 1.0, z) * smoothstep(1.35, 1.2, z) * smoothstep(0.12, 0.2, f) * smoothstep(0.62, 0.5, f)
        return np.clip(np.maximum.reduce([hump, shoulder, neck, crown, body, sleeve]), 0.0, 1) + 1e-6
    for w in (fleece(body, rng, shag, 34000, shaggy), wool(tree, rng, throat, 1500, 0.09, shaggy)):
        parts.append(dress(w, rig, flesh.weights(out(coordinates(w.data)), 0.05)))
    brush = tail(rng, (0, -0.8, 1.5), 260, 0.55, shaggy)
    at = out(coordinates(brush.data))
    a, b = smoothstep(1.42, 1.3, at[:, 2]), smoothstep(1.2, 1.1, at[:, 2])
    parts.append(dress(brush, rig, {"tail_1": 1 - a, "tail_2": a * (1 - b), "tail_3": a * b}))
    return rig, parts, flesh


# ── The goat ──

# Twice as large as life, so that the grid above is fine enough for its thin legs. The game draws it at half size.
GOAT = {
    **HORSE,
    "pelvis": (None, (0, -0.35, 1.27), (0, -0.66, 1.27)),
    "neck_1": ("chest", (0, 0.5, 1.28), (0, 0.68, 1.55)),
    "neck_2": ("neck_1", (0, 0.68, 1.55), (0, 0.85, 1.82)),
    "head": ("neck_2", (0, 0.85, 1.84), (0, 1.3, 1.62)),
    "tail_1": ("pelvis", (0, -0.72, 1.4), (0, -0.82, 1.48)),
    "tail_2": ("tail_1", (0, -0.82, 1.48), (0, -0.9, 1.45)),
    "tail_3": ("tail_2", (0, -0.9, 1.45), (0, -0.95, 1.36)),
}


class Face:
    """Where things are on a small head: (x, along, above), from the brow to the lips."""
    def __init__(self, brow, lips):
        self.brow = np.array(brow, float)
        self.way = (lips - self.brow) / np.linalg.norm(lips - self.brow)
        self.up = np.array([0, -self.way[2], self.way[1]])
        self.tilt = math.degrees(math.atan2(self.way[2], self.way[1]))

    def into(self, p):
        return np.stack([p[..., 0], (p - self.brow) @ self.way, (p - self.brow) @ self.up], -1)

    def at(self, x, along, above):
        return np.array([x, 0, 0]) + self.brow + self.way * along + self.up * above


GOAT_FACE = Face((0, 0.9, 1.9), (0, 1.3, 1.64))


def goat_flesh():
    f = Flesh((-0.92, -0.02), (1.45, 2.05, 0.44))
    f.loft([("pelvis", -0.34, 0.13), ("spine", 0.02, 0.15), ("chest", None, 0)], [
        (-0.78, 1.36, 1.2, 0.05), (-0.7, 1.43, 1.1, 0.12), (-0.56, 1.475, 0.98, 0.18), (-0.38, 1.465, 0.84, 0.225), (-0.16, 1.44, 0.765, 0.265), (0.05, 1.435, 0.755, 0.265),
        (0.24, 1.455, 0.77, 0.225), (0.38, 1.47, 0.8, 0.185), (0.52, 1.43, 0.87, 0.16), (0.62, 1.34, 0.96, 0.12), (0.68, 1.22, 1.06, 0.06)],
        narrow=lambda s: 0.3 + 0.0 * s)
    f.cone("neck_1", (0, 0.45, 1.22), (0, 0.67, 1.55), 0.2, 0.125, 0.56, 0.07)
    f.cone("neck_2", (0, 0.67, 1.55), (0, 0.86, 1.82), 0.125, 0.095, 0.64, 0.05)
    f.cone("scapula_", (0.1, 0.34, 1.36), (0.135, 0.56, 1.08), 0.07, 0.08, 0.6, 0.06)
    f.ball("humerus_", (0.145, 0.42, 0.98), (0.05, 0.12, 0.09), 0.04, 30)
    f.cone("radius_", (0.14, 0.4, 0.9), (0.13, 0.43, 0.52), 0.06, 0.034, 0.85, 0.03)
    f.ball("cannon_", (0.13, 0.435, 0.465), (0.037, 0.042, 0.055), 0.02)
    f.cone("cannon_", (0.13, 0.428, 0.43), (0.13, 0.41, 0.18), 0.029, 0.026, 0.95, 0.015)
    f.ball("pastern_", (0.13, 0.405, 0.163), (0.035, 0.04, 0.036), 0.016)
    f.cone("pastern_", (0.13, 0.415, 0.145), (0.13, 0.46, 0.08), 0.03, 0.036, 1, 0.014)
    f.ball("pelvis", (0.09, -0.52, 1.28), (0.1, 0.19, 0.16), 0.05, 12)
    f.cone("femur_", (0.11, -0.42, 1.2), (0.14, -0.335, 0.92), 0.115, 0.066, 0.62, 0.05)
    f.cone("femur_", (0.1, -0.62, 1.22), (0.13, -0.54, 0.88), 0.08, 0.055, 0.72, 0.06)
    f.cone("tibia_", (0.14, -0.39, 0.9), (0.135, -0.655, 0.575), 0.078, 0.032, 0.65, 0.04)
    f.cone("tibia_", (0.135, -0.58, 0.77), (0.135, -0.715, 0.59), 0.024, 0.016, 0.9, 0.02)
    f.ball("shank_", (0.135, -0.68, 0.54), (0.035, 0.046, 0.06), 0.02)
    f.cone("shank_", (0.135, -0.668, 0.5), (0.135, -0.65, 0.18), 0.03, 0.026, 0.95, 0.015)
    f.ball("ankle_", (0.135, -0.655, 0.163), (0.034, 0.04, 0.036), 0.016)
    f.cone("ankle_", (0.135, -0.645, 0.145), (0.135, -0.6, 0.08), 0.03, 0.036, 1, 0.014)
    # Two claws on every foot.
    for bone, x, at in (("hoof_", 0.13, 0.485), ("toe_", 0.135, -0.573)):
        for k in (-1, 1):
            f.cone(bone, (x + 0.02 * k, at - 0.03, 0.05), (x + 0.018 * k, at + 0.05, 0.022), 0.03, 0.018, 0.72, 0.008)
    # Head: a bulging forehead, a short straight face, a beard on the chin.
    f.loft([("head", None, 0)], [(-0.07, 0.01, -0.07, 0.04), (-0.02, 0.055, -0.105, 0.075), (0.06, 0.07, -0.125, 0.085), (0.14, 0.058, -0.13, 0.078), (0.22, 0.035, -0.115, 0.06), (0.3, 0.02, -0.095, 0.047), (0.37, 0.014, -0.085, 0.045),
        (0.42, 0.004, -0.08, 0.042), (0.455, -0.014, -0.066, 0.03), (0.475, -0.035, -0.055, 0.012)], place=GOAT_FACE.into, k=0.03, power=2.3)
    h, tilt = GOAT_FACE.at, GOAT_FACE.tilt
    f.ball("head", h(0.072, 0.115, 0.022), (0.022, 0.042, 0.022), 0.012, tilt)
    f.ball("head", h(0.0, 0.42, -0.085), (0.026, 0.034, 0.02), 0.02, tilt)
    f.ball(None, h(0.085, 0.118, 0.004), (0.022, 0.024, 0.014), tilt=tilt, cut=True)
    f.ball(None, h(0.028, 0.445, -0.012), (0.012, 0.02, 0.007), tilt=tilt + 40, cut=True)
    f.cone(None, h(0.05, 0.37, -0.056), h(0.022, 0.475, -0.046), 0.0028, 0.0028, cut=True)
    return f


def goat(color="dark", seed=1, blaze=0):
    """Returns (rig, parts, flesh), with the same bones as the horse: a long-haired goat of the black tents."""
    from cloth import under
    from gear import sweep
    rng = np.random.default_rng(seed)
    flesh = goat_flesh()
    body = flesh.mesh("goat")
    rig = skeleton("goat.rig", GOAT)
    co, h = out(coordinates(body.data)), GOAT_FACE.into(out(coordinates(body.data)))
    face = (co[:, 2] > 1.5) * (co[:, 1] > 0.75)
    eye = np.exp(-(((h[:, 1] - 0.118) / 0.03) ** 2 + ((h[:, 2] - 0.004) / 0.022) ** 2)) * face
    stripe = smoothstep(0.03, 0.015, np.abs(np.abs(co[:, 0]) - 0.058 + 0.06 * h[:, 1])) * smoothstep(0.02, 0.08, h[:, 1]) * face * (h[:, 2] > -0.05)
    shins = smoothstep(0.5, 0.35, co[:, 2] + 0.03 * np.sin(co[:, 1] * 50)) * smoothstep(0.06, 0.12, co[:, 2])
    attribute(body, "dark", np.clip(np.maximum(eye, smoothstep(0.07, 0.03, co[:, 2])), 0, 1))
    attribute(body, "white", np.clip(np.maximum(stripe, shins * 0.7), 0, 1))
    skin = coat("coat.goat", (0.06, 0.034, 0.021), (0.01, 0.008, 0.007), 0, 0.7, white=(0.34, 0.24, 0.15))
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    fleece, horn, wet = hair("goat.hair", (0.034, 0.02, 0.013)), Mix("horn.goat").done((0.1, 0.075, 0.052), 0.5), Mix("eye.goat").done((0.03, 0.016, 0.005), 0.05)
    parts = [body]
    for k in (1, -1):
        # Long ears that hang, and horns that sweep back and out.
        parts.append(stiff(leaf("ear", GOAT_FACE.at(0.078 * k, 0.0, 0.005), GOAT_FACE.at(0.15 * k, 0.1, -0.23), 0.05, 0.5, skin), rig, "head"))
        line = [GOAT_FACE.at((0.034 + 0.02 * t + 0.13 * t ** 2.2) * k, 0.015 - 0.1 * t - 0.27 * t ** 1.6, 0.045 + 0.36 * t - 0.24 * t ** 2) for t in np.linspace(0, 1, 30)]
        parts.append(stiff(finish(sweep("horn", out(line), [(0.034 * (1 - t) ** 0.75 + 0.004) * (1 + 0.07 * math.sin(t * 120)) for t in np.linspace(0, 1, 30)], 14), horn, 0), rig, "head"))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=0.02, location=tuple(out(GOAT_FACE.at(0.067 * k, 0.118, 0.004))))
        bpy.ops.object.transform_apply()
        parts.append(stiff(finish(bpy.context.object, wet, 0), rig, "head"))
    tree = under([body])
    def spots(rng, n):
        # Along back and flanks, thighs and throat.
        side = rng.choice([-1, 1], n)
        flank = np.stack([side * rng.uniform(0, 0.35, n), rng.uniform(-0.74, 0.58, n), rng.uniform(0.86, 1.75, n)], 1)
        neck = np.stack([side * 0.2 * rng.uniform(0, 1, n), rng.uniform(0.5, 0.95, n), rng.uniform(1.1, 1.7, n)], 1)
        return np.where((rng.uniform(0, 1, n) < 0.8)[:, None], flank, neck)
    shag = wool(tree, rng, spots, 7500, 0.2, fleece)
    parts.append(dress(shag, rig, flesh.weights(out(coordinates(shag.data)), 0.05)))
    beard = wool(tree, rng, lambda rng, n: np.array([GOAT_FACE.at(x, 0.36 + y, -0.14) for x, y in zip(rng.normal(0, 0.012, n), rng.normal(0, 0.025, n))]), 260, 0.24, fleece)
    parts.append(stiff(beard, rig, "head"))
    brush = tail(rng, (0, -0.74, 1.44), 220, 0.3, fleece, 0.35)
    parts.append(stiff(brush, rig, "tail_1"))
    return rig, parts, flesh


# ── The gazelle ──

# At twice its size too.
GAZELLE = {
    **GOAT,
    "neck_1": ("chest", (0, 0.5, 1.3), (0, 0.63, 1.64)),
    "neck_2": ("neck_1", (0, 0.63, 1.64), (0, 0.72, 1.98)),
    "head": ("neck_2", (0, 0.72, 2.0), (0, 1.1, 1.82)),
}
GAZELLE_FACE = Face((0, 0.75, 2.07), (0, 1.14, 1.85))


def gazelle_flesh():
    f = Flesh((-0.92, -0.02), (1.3, 2.24, 0.42))
    f.loft([("pelvis", -0.34, 0.13), ("spine", 0.02, 0.15), ("chest", None, 0)], [
        (-0.78, 1.38, 1.24, 0.045), (-0.7, 1.45, 1.15, 0.1), (-0.56, 1.485, 1.07, 0.145), (-0.38, 1.465, 1.0, 0.165), (-0.16, 1.452, 0.935, 0.18), (0.05, 1.448, 0.895, 0.182),
        (0.24, 1.44, 0.87, 0.17), (0.38, 1.455, 0.88, 0.145), (0.52, 1.43, 0.94, 0.125), (0.62, 1.36, 1.02, 0.095), (0.68, 1.26, 1.1, 0.05)],
        narrow=lambda s: 0.25 + 0.0 * s)
    f.cone("neck_1", (0, 0.47, 1.25), (0, 0.63, 1.64), 0.155, 0.085, 0.6, 0.07)
    f.cone("neck_2", (0, 0.63, 1.64), (0, 0.73, 1.99), 0.085, 0.07, 0.72, 0.05)
    f.cone("scapula_", (0.075, 0.34, 1.36), (0.11, 0.56, 1.1), 0.055, 0.062, 0.6, 0.05)
    f.ball("humerus_", (0.12, 0.43, 1.0), (0.04, 0.11, 0.075), 0.035, 30)
    f.cone("radius_", (0.125, 0.4, 0.92), (0.13, 0.43, 0.52), 0.046, 0.024, 0.85, 0.03)
    f.ball("cannon_", (0.13, 0.432, 0.465), (0.026, 0.031, 0.046), 0.018)
    f.cone("cannon_", (0.13, 0.428, 0.43), (0.13, 0.41, 0.18), 0.02, 0.018, 0.95, 0.012)
    f.ball("pastern_", (0.13, 0.405, 0.163), (0.025, 0.029, 0.03), 0.013)
    f.cone("pastern_", (0.13, 0.415, 0.145), (0.13, 0.46, 0.08), 0.021, 0.027, 1, 0.012)
    f.ball("pelvis", (0.08, -0.52, 1.3), (0.085, 0.17, 0.145), 0.05, 12)
    f.cone("femur_", (0.095, -0.42, 1.22), (0.125, -0.335, 0.93), 0.1, 0.05, 0.6, 0.05)
    f.cone("femur_", (0.085, -0.61, 1.24), (0.126, -0.49, 0.87), 0.072, 0.034, 0.7, 0.07)
    f.cone("tibia_", (0.13, -0.39, 0.91), (0.135, -0.655, 0.575), 0.062, 0.023, 0.65, 0.035)
    f.cone("tibia_", (0.132, -0.55, 0.77), (0.135, -0.695, 0.585), 0.024, 0.014, 0.9, 0.03)
    f.ball("shank_", (0.135, -0.68, 0.54), (0.025, 0.036, 0.052), 0.018)
    f.cone("shank_", (0.135, -0.668, 0.5), (0.135, -0.65, 0.18), 0.021, 0.018, 0.95, 0.013)
    f.ball("ankle_", (0.135, -0.655, 0.163), (0.025, 0.029, 0.03), 0.013)
    f.cone("ankle_", (0.135, -0.645, 0.145), (0.135, -0.6, 0.08), 0.021, 0.027, 1, 0.012)
    for bone, x, at in (("hoof_", 0.13, 0.48), ("toe_", 0.135, -0.578)):
        for k in (-1, 1):
            f.cone(bone, (x + 0.014 * k, at - 0.03, 0.045), (x + 0.012 * k, at + 0.055, 0.016), 0.022, 0.011, 0.72, 0.006)
    # Head: narrow, with a straight face and very large eyes.
    h, tilt = GAZELLE_FACE.at, GAZELLE_FACE.tilt
    f.loft([("head", None, 0)], [(-0.07, 0.01, -0.06, 0.035), (-0.02, 0.045, -0.095, 0.06), (0.06, 0.055, -0.11, 0.068), (0.14, 0.042, -0.108, 0.058), (0.22, 0.022, -0.094, 0.044), (0.29, 0.01, -0.078, 0.036), (0.35, 0.004, -0.07, 0.034),
        (0.395, -0.006, -0.065, 0.031), (0.425, -0.02, -0.055, 0.022), (0.44, -0.035, -0.048, 0.01)], place=GAZELLE_FACE.into, k=0.03, power=2.3)
    f.ball("head", h(0.058, 0.105, 0.02), (0.022, 0.042, 0.02), 0.012, tilt)
    f.ball(None, h(0.072, 0.108, 0.0), (0.02, 0.027, 0.017), tilt=tilt, cut=True)
    f.ball(None, h(0.021, 0.412, -0.016), (0.009, 0.015, 0.006), tilt=tilt + 40, cut=True)
    f.cone(None, h(0.038, 0.345, -0.05), h(0.016, 0.445, -0.042), 0.0022, 0.0022, cut=True)
    return f


def gazelle(color="fawn", seed=1, blaze=0):
    """Returns (rig, parts, flesh), with the same bones as the horse: a buck of the small desert gazelles."""
    from gear import sweep
    rng, face = np.random.default_rng(seed), GAZELLE_FACE
    flesh = gazelle_flesh()
    body = flesh.mesh("gazelle")
    rig = skeleton("gazelle.rig", GAZELLE)
    co = out(coordinates(body.data))
    x, along, up, h = np.abs(co[:, 0]), co[:, 1], co[:, 2], face.into(co)
    head = (up > 1.8) * (along > 0.68)
    trunk = smoothstep(0.66, 0.5, along) * smoothstep(0.84, 0.92, up) * np.maximum(smoothstep(-0.36, -0.26, along), smoothstep(0.1, 0.07, x))
    # A white belly under a dark band, a white seat, and two pale lines down the face.
    rim = 1.06 + 0.05 * along + 0.006 * np.sin(along * 23)
    band = smoothstep(rim - 0.01, rim + 0.012, up) * smoothstep(rim + 0.1, rim + 0.05, up) * smoothstep(-0.4, -0.28, along) * smoothstep(0.5, 0.36, along) * (x > 0.06)
    belly = smoothstep(rim + 0.012, rim - 0.012, up) * trunk
    seat = smoothstep(-0.69, -0.74, along) * smoothstep(1.0, 1.1, up)
    inside = smoothstep(0.125, 0.105, x) * smoothstep(1.06, 1.0, up) * smoothstep(0.3, 0.45, up)
    throat = smoothstep(0.015, -0.02, h[:, 2] + 0.08) * smoothstep(0.03, 0.1, h[:, 1]) * smoothstep(1.84, 1.95, up + 0.25 * (along - 0.8)) * head
    line = smoothstep(0.014, 0.006, np.abs(x - 0.05 + 0.07 * h[:, 1])) * smoothstep(0.0, 0.05, h[:, 1]) * smoothstep(0.4, 0.34, h[:, 1]) * head * (h[:, 2] > -0.03)
    eye = np.exp(-(((h[:, 1] - 0.108) / 0.032) ** 2 + (h[:, 2] / 0.022) ** 2)) * head
    cheek = smoothstep(0.02, 0.01, np.abs(x - 0.062 + 0.1 * h[:, 1])) * smoothstep(0.12, 0.16, h[:, 1]) * smoothstep(0.36, 0.3, h[:, 1]) * head * (h[:, 2] < 0.01) * (h[:, 2] > -0.045)
    nose = smoothstep(0.405, 0.425, h[:, 1]) * head
    attribute(body, "dark", np.clip(np.maximum.reduce([band * 0.8, eye, cheek * 0.7, nose * 0.9, smoothstep(0.06, 0.03, up)]), 0, 1))
    attribute(body, "white", np.clip(np.maximum.reduce([belly, seat, inside * 0.8, throat, line * 0.9]), 0, 1))
    skin = coat("coat.gazelle", (0.3, 0.145, 0.06), (0.045, 0.022, 0.012), 0, 0.72, white=(0.6, 0.52, 0.42))
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    horn, wet = Mix("horn.gazelle").done((0.035, 0.026, 0.02), 0.5), Mix("eye.gazelle").done((0.006, 0.004, 0.003), 0.04)
    parts = [body]
    for k in (1, -1):
        parts.append(stiff(leaf("ear", face.at(0.05 * k, -0.02, 0.03), face.at(0.17 * k, -0.17, 0.12), 0.05, 0.5, skin), rig, "head"))
        # Ringed horns that lean back and turn their tips up again.
        path = [face.at((0.026 + 0.03 * t + 0.045 * math.sin(math.pi * 0.75 * t)) * k, 0.03 - 0.44 * t + 0.1 * t ** 3, 0.04 + 0.2 * t + 0.2 * t ** 2) for t in np.linspace(0, 1, 60)]
        wide = [(0.023 * (1 - t) ** 0.7 + 0.003) * (1 + 0.11 * math.sin(t * 110) * (t < 0.75)) for t in np.linspace(0, 1, 60)]
        parts.append(stiff(finish(sweep("horn", out(path), wide, 14), horn, 0), rig, "head"))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=0.022, location=tuple(out(face.at(0.055 * k, 0.108, 0.0))))
        bpy.ops.object.transform_apply()
        parts.append(stiff(finish(bpy.context.object, wet, 0), rig, "head"))
    brush = tail(rng, (0, -0.77, 1.4), 200, 0.26, hair("gazelle.hair", (0.016, 0.01, 0.007)), 0.9)
    parts.append(stiff(brush, rig, "tail_1"))
    return rig, parts, flesh
