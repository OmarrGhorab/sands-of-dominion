"""Lions, dogs, cattle, sheep and donkeys, from the same muscles and bones as the horse in animal.py. Lengths in metres, or twice
that for the small ones, whose legs would be too thin for the grid; a point is (x, forward, up)."""
import math

import bpy
import numpy as np

import animal
from animal import GOAT, GOAT_FACE, HORSE, Face, Flesh, coat, dress, fleece, hair, leaf, out, skeleton, stiff, strands, tail, wool
from cloth import attribute, finish, smoothstep, under
from fabric import Mix
from people import coordinates


def eyes(parts, rig, at, size, material):
    """Two wet balls, the left one at `at`."""
    for k in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=size, location=tuple(out(np.array(at) * [k, 1, 1])))
        bpy.ops.object.transform_apply()
        parts.append(stiff(finish(bpy.context.object, material, 0), rig, "head"))


def paw(f, bone, x, at, wide, toe):
    """A soft foot with four toes, its middle at `at`."""
    f.ball(bone, (x, at - 0.01, wide * 0.5), (wide, wide * 1.1, wide * 0.55), wide * 0.25)
    for k, ahead in ((-0.66, 0.62), (-0.23, 0.92), (0.23, 0.92), (0.66, 0.62)):
        f.ball(bone, (x + wide * k, at + wide * ahead, toe * 0.8), (toe * 0.72, toe * 1.15, toe * 0.8), toe * 0.18)


# ── The lion ──

LION = {
    "pelvis": (None, (0, -0.42, 0.98), (0, -0.74, 0.95)),
    "spine": ("pelvis", (0, -0.42, 0.98), (0, 0.02, 0.95)),
    "chest": ("spine", (0, 0.02, 0.95), (0, 0.45, 0.94)),
    "neck_1": ("chest", (0, 0.45, 0.98), (0, 0.62, 1.08)),
    "neck_2": ("neck_1", (0, 0.62, 1.08), (0, 0.8, 1.17)),
    "head": ("neck_2", (0, 0.8, 1.2), (0, 1.16, 1.08)),
    "scapula_": ("chest", (0.1, 0.3, 1.1), (0.15, 0.52, 0.82)),
    "humerus_": ("scapula_", (0.15, 0.52, 0.82), (0.155, 0.33, 0.62)),
    "radius_": ("humerus_", (0.155, 0.33, 0.62), (0.14, 0.4, 0.21)),
    "cannon_": ("radius_", (0.14, 0.4, 0.21), (0.14, 0.43, 0.09)),
    "pastern_": ("cannon_", (0.14, 0.43, 0.09), (0.14, 0.47, 0.045)),
    "hoof_": ("pastern_", (0.14, 0.47, 0.045), (0.14, 0.55, 0.01)),
    "femur_": ("pelvis", (0.11, -0.56, 0.9), (0.15, -0.36, 0.6)),
    "tibia_": ("femur_", (0.15, -0.36, 0.6), (0.135, -0.69, 0.33)),
    "shank_": ("tibia_", (0.135, -0.69, 0.33), (0.135, -0.63, 0.09)),
    "ankle_": ("shank_", (0.135, -0.63, 0.09), (0.135, -0.59, 0.045)),
    "toe_": ("ankle_", (0.135, -0.59, 0.045), (0.135, -0.51, 0.01)),
    "tail_1": ("pelvis", (0, -0.77, 0.99), (0, -0.98, 0.8)),
    "tail_2": ("tail_1", (0, -0.98, 0.8), (0, -1.06, 0.52)),
    "tail_3": ("tail_2", (0, -1.06, 0.52), (0, -1.15, 0.32)),
}
LION_FACE = Face((0, 0.83, 1.24), (0, 1.2, 1.13))


def lion_flesh(male):
    f = Flesh((-1.24, -0.02), (1.32, 1.42, 0.4))
    big = 1.0 if male else 0.9
    f.loft([("pelvis", -0.4, 0.13), ("spine", 0.0, 0.15), ("chest", None, 0)], [
        (-0.82, 0.99, 0.88, 0.04), (-0.74, 1.045, 0.8, 0.105), (-0.6, 1.075, 0.72, 0.15), (-0.42, 1.06, 0.66, 0.16), (-0.24, 1.035, 0.61, 0.17), (-0.05, 1.03, 0.58, 0.185),
        (0.14, 1.045, 0.56, 0.19), (0.3, 1.09, 0.56, 0.18), (0.42, 1.1, 0.59, 0.165), (0.54, 1.07, 0.66, 0.14), (0.62, 1.0, 0.75, 0.09), (0.66, 0.93, 0.82, 0.05)],
        narrow=lambda s: 0.2 + 0.2 * np.exp(-((s - 0.35) / 0.16) ** 2))
    f.cone("neck_1", (0, 0.4, 0.93), (0, 0.64, 1.08), 0.185 * big, 0.155 * big, 0.74, 0.08)
    f.cone("neck_2", (0, 0.64, 1.08), (0, 0.86, 1.17), 0.155 * big, 0.135, 0.8, 0.06)
    # Fore: a heavy shoulder and upper arm, a straight forearm that is thick down to the wrist.
    f.cone("scapula_", (0.1, 0.28, 0.98), (0.145, 0.5, 0.82), 0.075, 0.09, 0.62, 0.08)
    f.ball("humerus_", (0.155, 0.42, 0.76), (0.062, 0.13, 0.105), 0.04, 35)
    f.ball("humerus_", (0.15, 0.5, 0.83), (0.058, 0.07, 0.08), 0.04)
    f.cone("radius_", (0.155, 0.34, 0.63), (0.14, 0.4, 0.25), 0.07 * big, 0.045 * big, 0.9, 0.03)
    f.ball("radius_", (0.158, 0.37, 0.53), (0.052, 0.062, 0.12), 0.02, -6)
    f.ball("radius_", (0.15, 0.285, 0.63), (0.035, 0.035, 0.045), 0.02)
    f.ball("cannon_", (0.14, 0.4, 0.21), (0.046 * big, 0.05 * big, 0.055), 0.02)
    f.cone("cannon_", (0.14, 0.405, 0.18), (0.14, 0.44, 0.07), 0.044 * big, 0.05 * big, 1, 0.02)
    paw(f, "hoof_", 0.14, 0.465, 0.064 * big, 0.034 * big)
    # Hind: a long thigh, a hock well off the ground.
    f.ball("pelvis", (0.085, -0.58, 0.93), (0.1, 0.19, 0.14), 0.05, 8)
    f.cone("femur_", (0.11, -0.52, 0.86), (0.15, -0.37, 0.62), 0.125, 0.075, 0.6, 0.05)
    f.cone("femur_", (0.1, -0.68, 0.87), (0.135, -0.56, 0.58), 0.08, 0.06, 0.72, 0.06)
    f.ball("femur_", (0.15, -0.36, 0.61), (0.045, 0.05, 0.055), 0.03)
    f.cone("tibia_", (0.15, -0.41, 0.59), (0.135, -0.67, 0.35), 0.078, 0.036, 0.68, 0.04)
    f.cone("tibia_", (0.138, -0.58, 0.52), (0.135, -0.725, 0.355), 0.028, 0.02, 0.8, 0.02)
    f.ball("shank_", (0.135, -0.695, 0.33), (0.036, 0.045, 0.05), 0.02)
    f.cone("shank_", (0.135, -0.68, 0.3), (0.135, -0.625, 0.08), 0.037 * big, 0.04 * big, 0.95, 0.02)
    paw(f, "toe_", 0.135, -0.585, 0.058 * big, 0.031 * big)
    f.swell("scapula_", (0.38, 0.97), (0.14, 0.045), -54, 0.008, 0.02)
    f.swell("humerus_", (0.36, 0.82), (0.13, 0.055), -60, 0.01, 0.014)
    f.swell("femur_", (-0.5, 0.82), (0.19, 0.06), -62, 0.01, 0.014)
    f.groove([(0.24, 1.0), (0.22, 0.84), (0.25, 0.7)], 0.008, 0.02, 0.02)
    f.groove([(-0.3, 0.92), (-0.33, 0.78)], 0.014, 0.05, 0.05)
    # A tail as thick as a thumb; its tuft is hair.
    for bone, a, b, ra, rb in (("tail_1", (0, -0.76, 0.98), (0, -0.98, 0.8), 0.036, 0.024), ("tail_2", (0, -0.98, 0.8), (0, -1.06, 0.52), 0.024, 0.02), ("tail_3", (0, -1.06, 0.52), (0, -1.15, 0.32), 0.02, 0.018)):
        f.cone(bone, a, b, ra, rb, 1, 0.02)
    # Head: a broad skull, a deep square muzzle with its pads, a strong chin.
    h, tilt = LION_FACE.at, LION_FACE.tilt
    f.loft([("head", None, 0)], [(-0.1, 0.01, -0.12, 0.06), (-0.04, 0.06, -0.17, 0.105), (0.04, 0.078, -0.195, 0.135), (0.11, 0.062, -0.2, 0.136), (0.18, 0.028, -0.192, 0.11), (0.24, 0.01, -0.182, 0.088),
        (0.3, 0.004, -0.172, 0.08), (0.345, -0.008, -0.158, 0.066), (0.372, -0.034, -0.13, 0.04)], place=LION_FACE.into, k=0.03, power=2.3)
    f.ball("head", h(0.108, 0.09, -0.085), (0.046, 0.08, 0.08), 0.03, tilt)
    f.ball("head", h(0.04, 0.325, -0.075), (0.048, 0.055, 0.052), 0.016, tilt)
    f.ball("head", h(0.0, 0.33, -0.148), (0.042, 0.042, 0.03), 0.016, tilt)
    f.cone("head", h(0.0, 0.12, 0.036), h(0.0, 0.34, 0.0), 0.05, 0.038, 1, 0.02)
    f.ball("head", h(0.0, 0.366, -0.012), (0.037, 0.024, 0.021), 0.008, tilt)
    f.ball("head", h(0.074, 0.145, 0.044), (0.034, 0.045, 0.02), 0.014, tilt - 10)
    f.ball(None, h(0.084, 0.168, 0.01), (0.022, 0.022, 0.014), tilt=tilt - 8, cut=True)
    f.cone(None, h(0.0, 0.384, -0.032), h(0.0, 0.376, -0.098), 0.004, 0.003, cut=True)
    f.cone(None, h(0.0, 0.378, -0.1), h(0.075, 0.29, -0.126), 0.0035, 0.0035, cut=True)
    # Round ears, hollow to the front.
    f.ball("head", h(0.1, -0.03, 0.082), (0.052, 0.028, 0.052), 0.016, tilt)
    f.ball(None, h(0.106, 0.004, 0.092), (0.032, 0.02, 0.034), tilt=tilt, cut=True)
    return f


def lion(color="male", seed=1, blaze=0):
    """Returns (rig, parts, flesh): a lion of the desert edge, or a lioness."""
    male, face, rng = color == "male", LION_FACE, np.random.default_rng(seed)
    flesh = lion_flesh(male)
    body = flesh.mesh("lion")
    rig = skeleton("lion.rig", LION)
    co = out(coordinates(body.data))
    x, along, up, h = np.abs(co[:, 0]), co[:, 1], co[:, 2], face.into(co)
    head = (up > 0.95) * (along > 0.76)
    nose = smoothstep(0.358, 0.372, h[:, 1]) * smoothstep(-0.036, -0.028, h[:, 2]) * (x < 0.045) * head
    rim = np.exp(-(((h[:, 1] - 0.168) / 0.03) ** 2 + ((h[:, 2] - 0.012) / 0.016) ** 2)) * (x > 0.045) * head
    tear = smoothstep(0.012, 0.004, np.abs(x - 0.076 + 0.18 * (h[:, 1] - 0.168))) * smoothstep(0.16, 0.18, h[:, 1]) * smoothstep(0.26, 0.2, h[:, 1]) * (h[:, 2] < 0.02) * head
    lips = smoothstep(0.012, 0.004, np.abs(h[:, 2] + 0.104 + 0.27 * (0.376 - h[:, 1]).clip(0))) * smoothstep(0.27, 0.3, h[:, 1]) * head
    dots = (np.sin(h[:, 1] * 420) * np.sin(h[:, 2] * 420) > 0.72) * smoothstep(0.32, 0.34, h[:, 1]) * (h[:, 2] < -0.04) * (h[:, 2] > -0.085) * head
    ears = smoothstep(0.07, 0.1, h[:, 2]) * smoothstep(-0.03, -0.05, h[:, 1]) * head
    tuft = smoothstep(0.42, 0.34, up) * (along < -0.95)
    attribute(body, "dark", np.clip(np.maximum.reduce([nose, rim, tear * 0.7, lips * 0.85, dots * 0.6, ears * 0.8, tuft]), 0, 1))
    belly = smoothstep(0.72, 0.6, up) * smoothstep(0.12, 0.07, x) * (along > -0.7) * (along < 0.6)
    chin = smoothstep(-0.11, -0.135, h[:, 2]) * smoothstep(0.1, 0.2, h[:, 1]) * head
    pads = smoothstep(0.28, 0.33, h[:, 1]) * smoothstep(-0.02, -0.05, h[:, 2]) * head * 0.7
    brow = np.exp(-(((h[:, 1] - 0.16) / 0.045) ** 2 + ((h[:, 2] - 0.034) / 0.014) ** 2)) * (x > 0.03) * head * 0.7
    inner = smoothstep(0.13, 0.1, x) * smoothstep(0.6, 0.45, up) * (up > 0.1) * 0.6
    attribute(body, "white", np.clip(np.maximum.reduce([belly * 0.8, chin, pads, brow, inner]), 0, 1))
    skin = coat(f"coat.lion.{color}", (0.33, 0.19, 0.08) if male else (0.36, 0.22, 0.105), (0.02, 0.011, 0.007), 0, 0.72, white=(0.6, 0.47, 0.32))
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    parts, tree = [body], under([body])
    eyes(parts, rig, face.at(0.069, 0.163, 0.011), 0.021, Mix("eye.lion").done((0.18, 0.085, 0.012), 0.05))
    brush = wool(tree, rng, lambda rng, n: np.stack([rng.normal(0, 0.012, n), rng.uniform(-1.17, -1.1, n), rng.uniform(0.3, 0.4, n)], 1), 420, 0.13, hair("tuft", (0.014, 0.008, 0.005)))
    parts.append(stiff(brush, rig, "tail_3"))
    if male:
        parts.append(ruff(body, rig, rng, flesh))
    return rig, parts, flesh


def ruff(body, rig, rng, flesh):
    """The mane: locks that start at the cheeks and run down neck, shoulders and chest, tawny by the face and nearly black below."""
    face = LION_FACE
    mesh = body.data
    co, normal = np.empty(len(mesh.vertices) * 3), np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", co); mesh.vertex_normals.foreach_get("vector", normal)
    co, normal = out(co.reshape(-1, 3)), out(normal.reshape(-1, 3))
    h = face.into(co)
    # Behind a ring around the face, in front of the shoulder blades, and under the chest.
    ring = smoothstep(0.1, 0.02, h[:, 1] + 0.35 * np.maximum(0, h[:, 2]) - 0.55 * np.maximum(0, -h[:, 2] - 0.1))
    back = smoothstep(0.26, 0.42, co[:, 1] + 0.5 * (co[:, 2] - 1.0).clip(0))
    low = smoothstep(0.62, 0.74, co[:, 2])
    share = np.where(co[:, 1] > 0.3, ring * back * low, 0) + 1e-9
    count = 16000
    at = rng.choice(len(co), count, p=share / share.sum())
    near = smoothstep(0.62, 0.9, co[at, 1])
    size = (0.22 - 0.1 * near + 0.1 * smoothstep(1.0, 0.8, co[at, 2])) * rng.uniform(0.65, 1.15, count)
    lean = np.stack([np.sin(co[at] @ w + p) for w, p in zip(rng.normal(0, 20, (3, 3)), rng.uniform(0, 6, 3))], 1)
    q, way = co[at] - normal[at] * 0.002, normal[at] * 0.6 + np.array([0, -0.55, -0.15]) + lean * 0.35
    line = []
    for _ in range(8):
        line.append(out(q))
        way /= np.linalg.norm(way, axis=1, keepdims=True)
        q = q + way * size[:, None] / 7
        way = way + np.array([0, -0.06, -0.24])
    line = np.stack(line, 1)
    tone = Mix("mane.lion")
    deep = tone.attribute("deep")
    material = tone.done(tone.blend(deep, tone.blend(tone.noise(30, 3), (0.22, 0.1, 0.032), (0.34, 0.18, 0.07)), (0.03, 0.014, 0.008)), 0.85)
    made = strands("ruff", line, material, 0.0046, out(normal[at] + rng.normal(0, 0.25, (count, 3)))[:, None])
    places = out(coordinates(made.data))
    from_face = face.into(places)
    attribute(made, "deep", np.clip(smoothstep(0.03, 0.2, 0.14 - from_face[:, 1] * 0.5 - 0.25 * (places[:, 2] - 0.95) + 0.03 * np.sin(places[:, 0] * 60)) * 0.95, 0, 1))
    a = smoothstep(0.52, 0.68, places[:, 1])
    b = smoothstep(0.74, 0.86, places[:, 1])
    dress(made, rig, {"chest": (1 - a) * 0.6, "neck_1": (1 - a) * 0.4 + a * (1 - b) * 0.6, "neck_2": a * (1 - b) * 0.4 + b * 0.3, "head": b * 0.7})
    return made


# ── The dog ──

# Twice as large as life, as the goat.
DOG = {
    "pelvis": (None, (0, -0.36, 1.2), (0, -0.66, 1.16)),
    "spine": ("pelvis", (0, -0.36, 1.2), (0, 0.05, 1.16)),
    "chest": ("spine", (0, 0.05, 1.16), (0, 0.45, 1.14)),
    "neck_1": ("chest", (0, 0.46, 1.18), (0, 0.62, 1.42)),
    "neck_2": ("neck_1", (0, 0.62, 1.42), (0, 0.74, 1.62)),
    "head": ("neck_2", (0, 0.74, 1.64), (0, 1.22, 1.5)),
    "scapula_": ("chest", (0.08, 0.3, 1.3), (0.115, 0.5, 1.02)),
    "humerus_": ("scapula_", (0.115, 0.5, 1.02), (0.12, 0.33, 0.78)),
    "radius_": ("humerus_", (0.12, 0.33, 0.78), (0.115, 0.38, 0.24)),
    "cannon_": ("radius_", (0.115, 0.38, 0.24), (0.115, 0.41, 0.1)),
    "pastern_": ("cannon_", (0.115, 0.41, 0.1), (0.115, 0.44, 0.045)),
    "hoof_": ("pastern_", (0.115, 0.44, 0.045), (0.115, 0.51, 0.01)),
    "femur_": ("pelvis", (0.09, -0.5, 1.08), (0.125, -0.3, 0.76)),
    "tibia_": ("femur_", (0.125, -0.3, 0.76), (0.115, -0.68, 0.38)),
    "shank_": ("tibia_", (0.115, -0.68, 0.38), (0.115, -0.64, 0.1)),
    "ankle_": ("shank_", (0.115, -0.64, 0.1), (0.115, -0.61, 0.045)),
    "toe_": ("ankle_", (0.115, -0.61, 0.045), (0.115, -0.54, 0.01)),
    "tail_1": ("pelvis", (0, -0.7, 1.16), (0, -0.88, 0.98)),
    "tail_2": ("tail_1", (0, -0.88, 0.98), (0, -1.06, 0.84)),
    "tail_3": ("tail_2", (0, -1.06, 0.84), (0, -1.28, 0.84)),
}
DOG_FACE = Face((0, 0.79, 1.68), (0, 1.28, 1.52))


def dog_flesh(stout):
    """`stout` from 0, a hound for running, to 1, a dog of the street."""
    f, s = Flesh((-1.36, -0.02), (1.42, 1.92, 0.4)), stout
    f.loft([("pelvis", -0.34, 0.13), ("spine", 0.0, 0.15), ("chest", None, 0)], [
        (-0.72, 1.19, 1.08, 0.035), (-0.64, 1.26, 1.0, 0.085), (-0.5, 1.3, 0.97, 0.115), (-0.32, 1.305, 0.95 - 0.08 * s, 0.11 + 0.03 * s), (-0.14, 1.29, 0.86 - 0.08 * s, 0.125 + 0.03 * s), (0.05, 1.275, 0.765 - 0.02 * s, 0.145 + 0.025 * s),
        (0.2, 1.29, 0.72, 0.15 + 0.02 * s), (0.34, 1.32, 0.73, 0.135 + 0.02 * s), (0.46, 1.28, 0.82, 0.115 + 0.02 * s), (0.54, 1.2, 0.92, 0.075), (0.58, 1.12, 1.0, 0.04)],
        narrow=lambda t: 0.25 + 0.0 * t)
    f.cone("neck_1", (0, 0.4, 1.15), (0, 0.62, 1.42), 0.135, 0.088 + 0.02 * s, 0.66, 0.06)
    f.cone("neck_2", (0, 0.62, 1.42), (0, 0.77, 1.64), 0.088 + 0.02 * s, 0.08 + 0.015 * s, 0.78, 0.05)
    f.cone("scapula_", (0.078, 0.3, 1.28), (0.11, 0.48, 1.03), 0.05, 0.062, 0.62, 0.05)
    f.ball("humerus_", (0.118, 0.4, 0.92), (0.042, 0.1, 0.09), 0.035, 40)
    f.cone("radius_", (0.12, 0.335, 0.79), (0.115, 0.38, 0.28), 0.046, 0.029 + 0.005 * s, 0.85, 0.03)
    f.ball("radius_", (0.118, 0.29, 0.79), (0.022, 0.026, 0.035), 0.016)
    f.ball("cannon_", (0.115, 0.385, 0.24), (0.031, 0.035, 0.045), 0.016)
    f.cone("cannon_", (0.115, 0.385, 0.21), (0.115, 0.415, 0.09), 0.027, 0.032, 1, 0.014)
    paw(f, "hoof_", 0.115, 0.445, 0.044, 0.026)
    f.ball("pelvis", (0.07, -0.5, 1.15), (0.072, 0.15, 0.12), 0.05, 10)
    f.cone("femur_", (0.09, -0.45, 1.06), (0.122, -0.31, 0.78), 0.1, 0.055, 0.56, 0.05)
    f.cone("femur_", (0.08, -0.58, 1.08), (0.115, -0.46, 0.74), 0.062, 0.044, 0.72, 0.06)
    f.cone("tibia_", (0.122, -0.34, 0.76), (0.115, -0.66, 0.41), 0.06, 0.025, 0.68, 0.035)
    f.cone("tibia_", (0.117, -0.55, 0.6), (0.115, -0.705, 0.405), 0.02, 0.014, 0.85, 0.025)
    f.ball("shank_", (0.115, -0.685, 0.38), (0.026, 0.035, 0.045), 0.016)
    f.cone("shank_", (0.115, -0.675, 0.35), (0.115, -0.64, 0.09), 0.026, 0.029, 0.95, 0.014)
    paw(f, "toe_", 0.115, -0.605, 0.04, 0.024)
    for bone, a, b, ra, rb in (("tail_1", (0, -0.69, 1.16), (0, -0.88, 0.98), 0.03, 0.02), ("tail_2", (0, -0.88, 0.98), (0, -1.06, 0.84), 0.02, 0.015), ("tail_3", (0, -1.06, 0.84), (0, -1.27, 0.84), 0.015, 0.01)):
        f.cone(bone, a, b, ra, rb, 1, 0.014)
    f.swell("femur_", (-0.42, 1.0), (0.16, 0.05), -60, 0.008, 0.014)
    f.swell("humerus_", (0.34, 0.98), (0.11, 0.045), -60, 0.008, 0.014)
    f.groove([(-0.26, 1.16), (-0.28, 1.04)], 0.01, 0.05, 0.05)
    # Head: long and narrow, with a stop between the eyes that grows with the street in its blood.
    h, tilt = DOG_FACE.at, DOG_FACE.tilt
    f.loft([("head", None, 0)], [(-0.07, 0.0, -0.06, 0.04), (-0.02, 0.045, -0.1, 0.07 + 0.012 * s), (0.06, 0.055 + 0.012 * s, -0.115, 0.08 + 0.014 * s), (0.14, 0.04 + 0.014 * s, -0.11, 0.07 + 0.012 * s), (0.2, 0.014, -0.1, 0.055 + 0.008 * s), (0.27, 0.002, -0.092, 0.046 + 0.008 * s),
        (0.34, -0.004, -0.086, 0.041 + 0.008 * s), (0.4, -0.01, -0.08, 0.036 + 0.006 * s), (0.435, -0.022, -0.07, 0.024)], place=DOG_FACE.into, k=0.025, power=2.3)
    f.ball("head", h(0.0, 0.442, -0.02), (0.023, 0.019, 0.018), 0.006, tilt)
    f.ball("head", h(0.05, 0.155, 0.02), (0.02, 0.034, 0.016), 0.012, tilt)
    f.ball(None, h(0.058, 0.165, 0.0), (0.017, 0.02, 0.0125), tilt=tilt, cut=True)
    f.cone(None, h(0.04, 0.33, -0.056), h(0.01, 0.445, -0.048), 0.0026, 0.0026, cut=True)
    return f


DOGS = {"hound": ((0.48, 0.34, 0.19), (0.05, 0.028, 0.016), (0.66, 0.56, 0.43)), "street": ((0.23, 0.115, 0.045), (0.018, 0.012, 0.009), (0.5, 0.38, 0.26))}


def dog(color="hound", seed=1, blaze=0):
    """Returns (rig, parts, flesh): a feathered desert hound, or a short-haired dog of the street."""
    hound, face, rng = color == "hound", DOG_FACE, np.random.default_rng(seed)
    flesh = dog_flesh(0.0 if hound else 1.0)
    body = flesh.mesh("dog")
    rig = skeleton("dog.rig", DOG)
    co = out(coordinates(body.data))
    x, along, up, h = np.abs(co[:, 0]), co[:, 1], co[:, 2], face.into(co)
    head = (up > 1.4) * (along > 0.72)
    nose = smoothstep(0.424, 0.434, h[:, 1]) * (h[:, 2] > -0.045) * head
    rim = np.exp(-(((h[:, 1] - 0.165) / 0.026) ** 2 + ((h[:, 2] - 0.0) / 0.016) ** 2)) * (x > 0.03) * head
    lips = smoothstep(0.008, 0.003, np.abs(h[:, 2] + 0.05)) * smoothstep(0.3, 0.34, h[:, 1]) * head
    saddle = 0 if hound else smoothstep(1.12, 1.24, up + 0.03 * np.sin(along * 17)) * smoothstep(0.55, 0.35, along) * 0.85
    mask = 0 if hound else smoothstep(0.24, 0.36, h[:, 1]) * head * 0.75
    attribute(body, "dark", np.clip(np.maximum.reduce([nose, rim * 0.9, lips * 0.7, saddle + 0 * x, mask + 0 * x]), 0, 1))
    belly = smoothstep(0.95, 0.82, up) * smoothstep(0.1, 0.05, x) * (up > 0.6)
    socks = smoothstep(0.34, 0.2, up)
    throat = smoothstep(-0.05, -0.09, h[:, 2]) * smoothstep(0.1, 0.16, h[:, 1]) * head
    attribute(body, "white", np.clip(np.maximum.reduce([belly, socks * 0.8, throat * 0.8]), 0, 1))
    main, points, white = DOGS[color]
    skin = coat(f"coat.dog.{color}", main, points, 0, 0.68, white=white)
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    parts, tree = [body], under([body])
    eyes(parts, rig, face.at(0.045, 0.162, 0.0), 0.0165, Mix("eye.dog").done((0.03, 0.013, 0.004), 0.05))
    for k in (1, -1):
        # Ears that hang on the hound, and stand up on the dog of the street.
        low = (0.12, 0.05, -0.17) if hound else (0.088, -0.03, 0.17)
        parts.append(stiff(leaf("ear", face.at(0.062 * k, 0.01, 0.035), face.at(low[0] * k, *low[1:]), 0.05, 0.45, skin), rig, "head"))
    feather = hair(f"feather.{color}", (0.36, 0.22, 0.1) if hound else (0.05, 0.026, 0.012), 0.6)
    if hound:
        fringe = lambda rng, n: np.array([face.at(k * (0.09 + 0.03 * t), 0.03 + 0.04 * t, 0.01 - 0.15 * t) for k, t in zip(rng.choice([-1, 1], n), rng.uniform(0.2, 1, n))])
        loose = np.array([out(p + [0, 0, 0]) for p in fringe(rng, 420)])
        drop = np.linspace(0, 1, 6)[None, :, None] * np.array([0, 0, -0.13]) + loose[:, None]
        parts.append(stiff(strands("fringe", drop + rng.normal(0, 0.006, drop.shape), feather, 0.003), rig, "head"))
    line = lambda rng, n: np.stack([rng.normal(0, 0.006, n), -0.84 - 0.44 * (t := rng.uniform(0, 1, n)), 1.0 - 0.17 * np.minimum(1, t * 2)], 1)
    brush = wool(tree, rng, line, 900 if hound else 260, 0.17 if hound else 0.05, feather)
    places = out(coordinates(brush.data))
    share = smoothstep(-1.0, -1.12, places[:, 1])
    parts.append(dress(brush, rig, {"tail_2": 1 - share, "tail_3": share}))
    return rig, parts, flesh


# ── Cattle ──

COW = {
    **HORSE,
    "pelvis": (None, (0, -0.4, 1.24), (0, -0.78, 1.24)),
    "spine": ("pelvis", (0, -0.4, 1.24), (0, 0.05, 1.2)),
    "chest": ("spine", (0, 0.05, 1.2), (0, 0.5, 1.16)),
    "neck_1": ("chest", (0, 0.55, 1.2), (0, 0.78, 1.28)),
    "neck_2": ("neck_1", (0, 0.78, 1.28), (0, 1.0, 1.38)),
    "head": ("neck_2", (0, 1.0, 1.42), (0, 1.4, 1.1)),
    "scapula_": ("chest", (0.14, 0.34, 1.3), (0.18, 0.6, 0.98)),
    "humerus_": ("scapula_", (0.18, 0.6, 0.98), (0.17, 0.4, 0.78)),
    "radius_": ("humerus_", (0.17, 0.4, 0.78), (0.16, 0.43, 0.42)),
    "cannon_": ("radius_", (0.16, 0.43, 0.42), (0.16, 0.42, 0.15)),
    "pastern_": ("cannon_", (0.16, 0.42, 0.15), (0.16, 0.46, 0.06)),
    "hoof_": ("pastern_", (0.16, 0.46, 0.06), (0.16, 0.52, 0.01)),
    "femur_": ("pelvis", (0.15, -0.58, 1.1), (0.19, -0.4, 0.8)),
    "tibia_": ("femur_", (0.19, -0.4, 0.8), (0.16, -0.74, 0.5)),
    "shank_": ("tibia_", (0.16, -0.74, 0.5), (0.16, -0.7, 0.15)),
    "ankle_": ("shank_", (0.16, -0.7, 0.15), (0.16, -0.66, 0.06)),
    "toe_": ("ankle_", (0.16, -0.66, 0.06), (0.16, -0.6, 0.01)),
    "tail_1": ("pelvis", (0, -0.87, 1.34), (0, -0.93, 1.05)),
    "tail_2": ("tail_1", (0, -0.93, 1.05), (0, -0.93, 0.72)),
    "tail_3": ("tail_2", (0, -0.93, 0.72), (0, -0.92, 0.42)),
}
COW_FACE = Face((0, 1.03, 1.47), (0, 1.43, 1.1))


def cow_flesh():
    f = Flesh((-1.0, -0.02), (1.56, 1.74, 0.46))
    f.loft([("pelvis", -0.38, 0.13), ("spine", 0.0, 0.15), ("chest", None, 0)], [
        (-0.9, 1.34, 1.2, 0.07), (-0.84, 1.385, 1.05, 0.15), (-0.7, 1.4, 0.88, 0.235), (-0.54, 1.41, 0.76, 0.27), (-0.34, 1.375, 0.66, 0.31), (-0.12, 1.355, 0.6, 0.335),
        (0.1, 1.35, 0.585, 0.325), (0.28, 1.375, 0.6, 0.28), (0.42, 1.41, 0.63, 0.235), (0.56, 1.385, 0.69, 0.2), (0.68, 1.32, 0.78, 0.15), (0.76, 1.22, 0.88, 0.08)],
        narrow=lambda s: 0.3 + 0.28 * np.exp(-((s - 0.42) / 0.16) ** 2))
    # Hip bones and the root of the tail stand out.
    f.ball("pelvis", (0.2, -0.5, 1.33), (0.05, 0.06, 0.05), 0.05)
    f.ball("pelvis", (0.07, -0.84, 1.33), (0.05, 0.05, 0.05), 0.05)
    f.cone("neck_1", (0, 0.5, 1.13), (0, 0.8, 1.27), 0.25, 0.175, 0.5, 0.07)
    f.cone("neck_2", (0, 0.8, 1.27), (0, 1.04, 1.37), 0.175, 0.13, 0.58, 0.05)
    # A hump of the eastern breeds over the shoulders, and a dewlap from chin to brisket.
    f.ball("chest", (0, 0.42, 1.43), (0.07, 0.17, 0.085), 0.07, -12)
    f.cone("neck_1", (0, 0.82, 0.98), (0, 0.62, 0.72), 0.06, 0.09, 0.28, 0.05)
    f.cone("neck_2", (0, 1.02, 1.18), (0, 0.82, 0.98), 0.045, 0.06, 0.3, 0.05)
    f.cone("scapula_", (0.14, 0.34, 1.28), (0.18, 0.58, 1.0), 0.085, 0.1, 0.6, 0.06)
    f.ball("humerus_", (0.185, 0.45, 0.9), (0.065, 0.14, 0.11), 0.05, 30)
    f.cone("radius_", (0.172, 0.405, 0.8), (0.16, 0.43, 0.47), 0.078, 0.046, 0.85, 0.03)
    f.ball("cannon_", (0.16, 0.435, 0.42), (0.046, 0.05, 0.058), 0.02)
    f.cone("cannon_", (0.16, 0.43, 0.38), (0.16, 0.42, 0.17), 0.034, 0.032, 0.95, 0.015)
    f.ball("pastern_", (0.16, 0.418, 0.15), (0.041, 0.046, 0.04), 0.016)
    f.cone("pastern_", (0.16, 0.425, 0.13), (0.16, 0.46, 0.07), 0.036, 0.042, 1, 0.014)
    f.ball("pelvis", (0.125, -0.66, 1.18), (0.13, 0.21, 0.2), 0.06, 8)
    f.cone("femur_", (0.15, -0.55, 1.1), (0.19, -0.42, 0.82), 0.14, 0.08, 0.6, 0.05)
    f.cone("femur_", (0.13, -0.78, 1.12), (0.16, -0.66, 0.78), 0.095, 0.07, 0.72, 0.06)
    f.cone("tibia_", (0.185, -0.45, 0.8), (0.162, -0.72, 0.53), 0.092, 0.042, 0.68, 0.04)
    f.cone("tibia_", (0.162, -0.66, 0.7), (0.16, -0.775, 0.53), 0.028, 0.02, 0.9, 0.02)
    f.ball("shank_", (0.16, -0.735, 0.49), (0.044, 0.056, 0.064), 0.02)
    f.cone("shank_", (0.16, -0.72, 0.45), (0.16, -0.7, 0.17), 0.036, 0.033, 0.95, 0.015)
    f.ball("ankle_", (0.16, -0.7, 0.15), (0.041, 0.046, 0.04), 0.016)
    f.cone("ankle_", (0.16, -0.695, 0.13), (0.16, -0.66, 0.07), 0.036, 0.042, 1, 0.014)
    for bone, x, at in (("hoof_", 0.16, 0.48), ("toe_", 0.16, -0.64)):
        for k in (-1, 1):
            f.cone(bone, (x + 0.026 * k, at - 0.035, 0.05), (x + 0.024 * k, at + 0.05, 0.022), 0.038, 0.022, 0.72, 0.008)
    # Udder.
    f.ball("pelvis", (0.05, -0.5, 0.68), (0.085, 0.12, 0.085), 0.03)
    for at in (-0.45, -0.55):
        f.cone("pelvis", (0.06, at, 0.63), (0.065, at, 0.55), 0.018, 0.014, 1, 0.014)
    f.swell("femur_", (-0.66, 1.06), (0.24, 0.07), -66, 0.008, 0.02)
    f.swell("humerus_", (0.4, 1.02), (0.16, 0.07), -65, 0.01, 0.02)
    f.groove([(-0.36, 1.26), (-0.4, 1.05)], 0.02, 0.07, 0.06)
    f.groove([(0.27, 1.25), (0.25, 1.05), (0.3, 0.86)], 0.008, 0.02, 0.02)
    for n in range(5):
        at = 0.08 - 0.075 * n
        f.groove([(at, 1.24), (at - 0.04, 1.02), (at - 0.02, 0.8)], 0.0, 0.026, 0.02)
    f.cone("tail_1", (0, -0.87, 1.34), (0, -0.93, 1.05), 0.03, 0.021, 1, 0.02)
    f.cone("tail_2", (0, -0.93, 1.05), (0, -0.93, 0.72), 0.021, 0.017, 1, 0.02)
    f.cone("tail_3", (0, -0.93, 0.72), (0, -0.925, 0.6), 0.017, 0.016, 1, 0.02)
    # Head: a long flat face, broad between the horns, with a wide wet muzzle.
    h, tilt = COW_FACE.at, COW_FACE.tilt
    f.loft([("head", None, 0)], [(-0.06, 0.02, -0.08, 0.06), (0.0, 0.045, -0.13, 0.098), (0.08, 0.05, -0.17, 0.105), (0.17, 0.048, -0.18, 0.102), (0.26, 0.036, -0.16, 0.078), (0.36, 0.026, -0.125, 0.062), (0.45, 0.022, -0.105, 0.062),
        (0.51, 0.012, -0.095, 0.064), (0.545, -0.006, -0.08, 0.05), (0.56, -0.03, -0.06, 0.02)], place=COW_FACE.into, k=0.03, power=2.5)
    f.ball("head", h(0.085, 0.175, 0.02), (0.024, 0.045, 0.024), 0.014, tilt)
    f.ball(None, h(0.1, 0.18, 0.0), (0.024, 0.026, 0.016), tilt=tilt, cut=True)
    f.ball(None, h(0.042, 0.53, -0.008), (0.018, 0.022, 0.01), tilt=tilt + 40, cut=True)
    f.cone(None, h(0.07, 0.44, -0.07), h(0.03, 0.56, -0.056), 0.003, 0.003, cut=True)
    return f


def cow(color="brown", seed=1, blaze=0):
    """Returns (rig, parts, flesh): a small humped cow of the villages."""
    from gear import sweep
    face, rng = COW_FACE, np.random.default_rng(seed)
    flesh = cow_flesh()
    body = flesh.mesh("cow")
    rig = skeleton("cow.rig", COW)
    co = out(coordinates(body.data))
    x, along, up, h = np.abs(co[:, 0]), co[:, 1], co[:, 2], face.into(co)
    head = (up > 1.02) * (along > 0.98)
    muzzle = smoothstep(0.47, 0.51, h[:, 1]) * head
    eye = np.exp(-(((h[:, 1] - 0.18) / 0.035) ** 2 + (h[:, 2] / 0.022) ** 2)) * (x > 0.05) * head
    shade = smoothstep(0.35, 0.6, along) * smoothstep(1.06, 0.8, along) * 0.45 * (1 - head)
    attribute(body, "dark", np.clip(np.maximum.reduce([muzzle, eye, shade, smoothstep(0.09, 0.06, up), smoothstep(0.3, 0.05, up) * 0.4]), 0, 1))
    ring = smoothstep(0.43, 0.46, h[:, 1]) * smoothstep(0.5, 0.47, h[:, 1]) * head
    belly = smoothstep(0.78, 0.64, up) * smoothstep(0.2, 0.1, x) * (along < 0.5)
    attribute(body, "white", np.clip(np.maximum.reduce([ring * 0.9, belly * 0.7]), 0, 1))
    main = {"brown": (0.2, 0.082, 0.032), "pale": (0.42, 0.31, 0.2)}[color]
    skin = coat(f"coat.cow.{color}", main, (0.016, 0.011, 0.009), 0, 0.62, white=(0.5, 0.4, 0.29))
    finish(body, skin, 0)
    dress(body, rig, flesh.weights(co))
    parts, tree = [body], under([body])
    eyes(parts, rig, face.at(0.082, 0.177, 0.001), 0.0225, Mix("eye.cow").done((0.008, 0.005, 0.003), 0.04))
    horn = Mix("horn.cow").done((0.2, 0.15, 0.1), 0.4)
    for k in (1, -1):
        parts.append(stiff(leaf("ear", face.at(0.1 * k, 0.03, -0.01), face.at(0.29 * k, 0.07, -0.04), 0.05, 0.55, skin), rig, "head"))
        line = [face.at((0.06 + 0.15 * math.sin(t * 1.9) * 0.9) * k, -0.01 + 0.06 * t, 0.045 + 0.05 * t + 0.19 * t * t) for t in np.linspace(0, 1, 24)]
        parts.append(stiff(finish(sweep("horn", out(line), [0.028 * (1 - t) ** 0.7 + 0.004 for t in np.linspace(0, 1, 24)], 14), horn, 0), rig, "head"))
    tuft = wool(tree, rng, lambda rng, n: np.stack([rng.normal(0, 0.01, n), rng.normal(-0.925, 0.01, n), rng.uniform(0.58, 0.72, n)], 1), 420, 0.26, hair("tuft.cow", (0.012, 0.008, 0.006)))
    parts.append(stiff(tuft, rig, "tail_3"))
    return rig, parts, flesh


# ── Sheep ──

def sheep_flesh():
    """A goat's legs and head under a coat of wool, and the broad fat tail of the desert breeds."""
    f = animal.goat_flesh()
    f.loft([("pelvis", -0.34, 0.13), ("spine", 0.02, 0.15), ("chest", None, 0)], [
        (-0.8, 1.36, 1.03, 0.1), (-0.73, 1.47, 0.9, 0.2), (-0.6, 1.54, 0.8, 0.275), (-0.38, 1.55, 0.72, 0.31), (-0.14, 1.53, 0.68, 0.33), (0.08, 1.52, 0.68, 0.325),
        (0.26, 1.53, 0.69, 0.3), (0.42, 1.53, 0.73, 0.26), (0.56, 1.48, 0.8, 0.215), (0.66, 1.38, 0.9, 0.15), (0.72, 1.24, 1.02, 0.07)], narrow=lambda s: 0.2 + 0.0 * s, k=0.04)
    f.cone("neck_1", (0, 0.46, 1.24), (0, 0.68, 1.52), 0.23, 0.165, 0.7, 0.07)
    f.cone("femur_", (0.12, -0.52, 1.14), (0.15, -0.44, 0.9), 0.17, 0.11, 0.6, 0.06)
    f.ball("tail_1", (0.07, -0.77, 1.14), (0.1, 0.07, 0.19), 0.05)
    return f


def sheep(color="white", seed=1, blaze=0):
    """Returns (rig, parts, flesh): a ewe with a brown face and a pale fleece."""
    face, rng = GOAT_FACE, np.random.default_rng(seed)
    flesh = sheep_flesh()
    body = flesh.mesh("sheep")
    rig = skeleton("sheep.rig", {**GOAT, "tail_1": ("pelvis", (0, -0.78, 1.32), (0, -0.88, 1.12)), "tail_2": ("tail_1", (0, -0.88, 1.12), (0, -0.9, 1.02)), "tail_3": ("tail_2", (0, -0.9, 1.02), (0, -0.9, 0.95))})
    co = out(coordinates(body.data))
    x, along, up, h = np.abs(co[:, 0]), co[:, 1], co[:, 2], face.into(co)
    head = (up > 1.5) * (along > 0.75)
    skin_ = np.maximum(smoothstep(0.0, 0.06, h[:, 1] + 0.02) * head, smoothstep(0.66, 0.54, up))
    eye = np.exp(-(((h[:, 1] - 0.118) / 0.03) ** 2 + ((h[:, 2] - 0.004) / 0.022) ** 2)) * head
    attribute(body, "dark", np.clip(np.maximum.reduce([skin_, eye]), 0, 1))
    attribute(body, "white", np.zeros(len(co)))
    coat_ = coat("coat.sheep", (0.5, 0.42, 0.31), (0.085, 0.038, 0.018), 0, 0.8, white=(0.5, 0.42, 0.31))
    finish(body, coat_, 0)
    dress(body, rig, flesh.weights(co))
    parts, tree = [body], under([body])
    eyes(parts, rig, face.at(0.067, 0.118, 0.004), 0.02, Mix("eye.sheep").done((0.03, 0.016, 0.005), 0.05))
    for k in (1, -1):
        parts.append(stiff(leaf("ear", face.at(0.078 * k, 0.0, 0.005), face.at(0.17 * k, 0.08, -0.15), 0.05, 0.5, coat_), rig, "head"))
    shag = lambda p: np.clip(0.3 * smoothstep(0.72, 0.86, p[:, 2]) * (1 - smoothstep(-0.02, 0.05, face.into(p)[:, 1]) * (p[:, 2] > 1.5) * (p[:, 1] > 0.75)), 0, 1) + 1e-7
    curls = fleece(body, rng, shag, 30000, hair("fleece.sheep", (0.5, 0.42, 0.32), 0.9))
    parts.append(dress(curls, rig, flesh.weights(out(coordinates(curls.data)), 0.05)))
    return rig, parts, flesh


# ── Donkeys ──

def donkey(color="grey", seed=1, blaze=0):
    """Returns (rig, parts, flesh): the horse with a larger head, long ears, a brush of a mane and a tail with a tuft."""
    rng = np.random.default_rng(seed)
    flesh = animal.horse_flesh()
    body = flesh.mesh("donkey")
    rig = skeleton("donkey.rig", HORSE)
    co = out(coordinates(body.data))
    weights, h = flesh.weights(co), animal.head_place(co)
    x, along, up = np.abs(co[:, 0]), co[:, 1], co[:, 2]
    head = (up > 1.3) * (along > 0.95)
    eye = np.exp(-(((h[:, 1] - 0.17) / 0.03) ** 2 + ((h[:, 2] - 0.013) / 0.02) ** 2)) * (up > 1.5) * (x > 0.05)
    nose = smoothstep(0.57, 0.6, h[:, 1]) * head
    # The cross: a line down the back and one over the shoulders.
    cross = np.maximum(smoothstep(0.03, 0.015, x) * (up > 1.35) * (along < 0.95), smoothstep(0.035, 0.018, np.abs(along - 0.36 - 0.1 * (1.5 - up))) * smoothstep(1.12, 1.22, up))
    attribute(body, "dark", np.clip(np.maximum.reduce([eye, nose * 0.8, cross * 0.85, smoothstep(0.1, 0.07, up)]), 0, 1))
    muzzle = smoothstep(0.38, 0.46, h[:, 1]) * head
    ring = np.exp(-(((h[:, 1] - 0.17) / 0.055) ** 2 + ((h[:, 2] - 0.01) / 0.04) ** 2)) * (up > 1.5) * (x > 0.04)
    belly = smoothstep(1.0, 0.86, up) * smoothstep(0.24, 0.12, x) * (along < 0.6)
    inside = smoothstep(0.14, 0.11, x) * smoothstep(0.95, 0.8, up)
    attribute(body, "white", np.clip(np.maximum.reduce([muzzle * 0.9, ring * 0.8, belly * 0.9, inside * 0.7]), 0, 1))
    skin = coat("coat.donkey", (0.2, 0.165, 0.135), (0.03, 0.024, 0.02), 0, 0.78, white=(0.56, 0.5, 0.42))
    finish(body, skin, 0)
    dress(body, rig, weights)
    parts, tree = [body], under([body])
    horn, dark = Mix("horn").done((0.045, 0.034, 0.027), 0.45), hair("mane.donkey", (0.025, 0.02, 0.017), 0.6)
    eyes(parts, rig, animal.on_head(0.071, 0.168, 0.013), 0.0215, Mix("eye.donkey").done((0.01, 0.006, 0.004), 0.04))
    for s, k in (("l", 1), ("r", -1)):
        parts.append(stiff(leaf("ear", animal.on_head(0.04 * k, 0.0, 0.04), animal.on_head(0.115 * k, -0.24, 0.2), 0.042, 0.75, skin), rig, "head"))
        parts.append(stiff(animal.foot((0.13 * k, 0.482), 0.055, 0.048, 0.08, horn), rig, f"hoof_{s}"))
        parts.append(stiff(animal.foot((0.135 * k, -0.575), 0.053, 0.046, 0.08, horn), rig, f"toe_{s}"))
    crest = lambda rng, n: np.stack([rng.normal(0, 0.008, n), 0.42 + 0.58 * (t := rng.uniform(0, 1, n)), 1.53 + 0.4 * t], 1)
    bristle = []
    for p in crest(rng, 1500):
        top = tree.ray_cast(out(np.array([0, p[1], p[2] + 1])).tolist(), (0, 0, -1))[0]
        root, way = np.array([p[0], p[1], top[2] - 0.005]), np.array([rng.normal(0, 0.12), rng.normal(-0.35, 0.1), 1.0])
        bristle.append([out(root + way / np.linalg.norm(way) * 0.085 * s * rng.uniform(0.8, 1.1)) for s in np.linspace(0, 1, 4)])
    brush = strands("mane", np.array(bristle), dark, 0.004, (1, 0, 0))
    share = smoothstep(0.66, 0.86, out(coordinates(brush.data))[:, 1])
    parts.append(dress(brush, rig, {"neck_1": 1 - share, "neck_2": share}))
    from gear import sweep
    line = [(0, -0.77 - 0.14 * math.sin(t * 1.5), 1.4 - 0.72 * t) for t in np.linspace(0, 1, 20)]
    rope = finish(sweep("tail", out(line), [0.03 - 0.014 * t for t in np.linspace(0, 1, 20)], 12), skin, 0)
    tuft = tail(rng, (0, -0.88, 0.76), 260, 0.42, dark, 3.0)
    for part in (rope, tuft):
        at = out(coordinates(part.data))[:, 2]
        a, b = smoothstep(1.3, 1.1, at), smoothstep(0.95, 0.75, at)
        parts.append(dress(part, rig, {"tail_1": 1 - a, "tail_2": a * (1 - b), "tail_3": a * b}))
    return rig, parts, flesh
