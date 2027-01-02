"""Hens, doves and crows, on two legs and two wings. Three times as large as life, so that feathers and toes are not lost on the
grid. A point is (x, forward, up). The wings are modelled spread; on the ground they vanish and the folded ones of the body remain."""
import math

import numpy as np

from animal import Face, Flesh, coat, dress, out, skeleton, stiff
from beasts import eyes
from cloth import attribute, finish, new_object, smoothstep
from fabric import Mix, plain
from people import coordinates

BIRD = {
    "pelvis": (None, (0, 0, 0.8), (0, -0.25, 0.84)),
    "chest": ("pelvis", (0, 0, 0.8), (0, 0.25, 0.86)),
    "neck_1": ("chest", (0, 0.25, 0.88), (0, 0.34, 1.02)),
    "neck_2": ("neck_1", (0, 0.34, 1.02), (0, 0.37, 1.18)),
    "head": ("neck_2", (0, 0.37, 1.2), (0, 0.56, 1.19)),
    "tail_1": ("pelvis", (0, -0.3, 0.88), (0, -0.62, 1.0)),
    "femur_": ("pelvis", (0.08, 0.02, 0.62), (0.09, 0.07, 0.36)),
    "shank_": ("femur_", (0.09, 0.07, 0.36), (0.09, 0.03, 0.05)),
    "toe_": ("shank_", (0.09, 0.03, 0.05), (0.09, 0.14, 0.01)),
    "wing_": ("chest", (0.1, 0.16, 0.92), (0.62, 0.2, 0.94)),
    "tip_": ("wing_", (0.62, 0.2, 0.94), (1.3, 0.05, 0.94)),
}
# Main colour, dark parts, breast and face, legs and beak; how upright, how long the tail, comb or none.
KINDS = {
    "hen": dict(coat=((0.26, 0.1, 0.03), (0.03, 0.02, 0.015), (0.42, 0.22, 0.08)), horn=(0.45, 0.3, 0.09), comb=0.6, tail=(0.34, 62), plump=1.0),
    "cock": dict(coat=((0.05, 0.03, 0.02), (0.012, 0.018, 0.015), (0.4, 0.14, 0.025)), horn=(0.45, 0.3, 0.09), comb=1.0, tail=(0.6, 70), plump=0.95),
    "dove": dict(coat=((0.5, 0.47, 0.43), (0.1, 0.1, 0.11), (0.62, 0.6, 0.56)), horn=(0.28, 0.1, 0.07), comb=0, tail=(0.42, 12), plump=0.8),
    "crow": dict(coat=((0.016, 0.016, 0.019), (0.01, 0.01, 0.012), (0.02, 0.02, 0.024)), horn=(0.02, 0.02, 0.022), comb=0, tail=(0.48, 8), plump=0.8),
}


def quills(name, feathers, material):
    """Flat feathers: (root, tip, half its width)."""
    verts, faces = [], []
    for root, tip, wide in feathers:
        root, tip = np.array(root, float), np.array(tip, float)
        way = tip - root
        side = np.cross(way, [0, 0, 1.0]); side /= np.linalg.norm(side)
        base = len(verts)
        for t, w in ((0, 0.5), (0.3, 0.9), (0.7, 1.0), (0.9, 0.7), (1.0, 0.2)):
            verts += [root + way * t - side * wide * w, root + way * t + side * wide * w]
        faces += [(base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2) for i in range(4)]
    return finish(new_object(name, out(verts), faces), material, 0.006)


def bird(color="hen", seed=1, blaze=0):
    """Returns (rig, parts, flesh)."""
    kind, face = KINDS[color], Face((0, 0.36, 1.25), (0, 0.6, 1.21))
    fowl, full = kind["comb"] > 0, kind["plump"]
    f = Flesh((-0.5, -0.01), (0.72, 1.42, 0.34))
    f.loft([("pelvis", -0.02, 0.1), ("chest", None, 0)], [
        (-0.4, 0.95, 0.86, 0.04), (-0.32, 0.99, 0.74, 0.1), (-0.18, 1.0, 0.64, 0.165 * full), (0.0, 1.0, 0.58, 0.195 * full), (0.16, 1.02, 0.6, 0.185 * full), (0.28, 1.04, 0.68, 0.145 * full), (0.36, 1.0, 0.8, 0.08)], narrow=lambda s: 0.2 + 0 * s)
    f.cone("neck_1", (0, 0.24, 0.92), (0, 0.34, 1.05), 0.125 * full, 0.085, 1, 0.06)
    f.cone("neck_2", (0, 0.34, 1.05), (0, 0.38, 1.19), 0.085, 0.07, 1, 0.05)
    h, tilt = face.at, face.tilt
    f.ball("head", h(0, 0.035, -0.02), (0.066, 0.09, 0.07), 0.03, tilt)
    f.cone("femur_", (0.085, 0.02, 0.66), (0.09, 0.07, 0.4), 0.085 * full, 0.032, 0.9, 0.05)
    # Wings at rest, along the body.
    f.ball("chest", (0.165 * full, 0.0, 0.85), (0.045, 0.27, 0.125), 0.02, -14)
    body = f.mesh("bird")
    rig = skeleton("bird.rig", BIRD)
    co = out(coordinates(body.data))
    along, up = co[:, 1], co[:, 2]
    side = smoothstep(0.12, 0.16, np.abs(co[:, 0])) * smoothstep(0.72, 0.76, up) * (along < 0.24)
    barred = smoothstep(0.2, 0.7, np.sin(along * 46 + up * 16)) * side * 0.6 + smoothstep(-0.2, -0.3, along) * 0.8
    attribute(body, "dark", np.clip(barred, 0, 1))
    attribute(body, "white", np.clip(np.maximum(smoothstep(0.98, 1.08, up) * (along > 0.2) * 0.8, smoothstep(0.72, 0.64, up) * 0.5), 0, 1))
    main, dark, pale = kind["coat"]
    skin = coat(f"coat.{color}", main, dark, 0, 0.7, white=pale)
    finish(body, skin, 0)
    dress(body, rig, f.weights(co))
    horn, red = plain(f"horn.{color}", kind["horn"], 0.5), plain("comb", (0.4, 0.025, 0.015), 0.55)
    quill, flight = plain(f"quill.{color}", main, 0.7), plain(f"flight.{color}", dark, 0.65)
    parts = [body]
    eyes(parts, rig, h(0.052, 0.055, 0.0), 0.014, Mix("eye.bird").done((0.03, 0.012, 0.004), 0.06))
    from gear import sweep
    beak = [h(0, 0.1, -0.02), h(0, 0.16, -0.025), h(0, 0.215, -0.045)]
    parts.append(stiff(finish(sweep("beak", out(beak), [0.034, 0.024, 0.004], 10), horn, 0), rig, "head"))
    if fowl:
        big = kind["comb"]
        for k in range(4):
            at = h(0, -0.01 + 0.035 * k, 0.045)
            parts.append(stiff(finish(sweep("comb", out([at, at + np.array([0, -0.01, (0.05 + 0.03 * math.sin(k)) * big])]), [0.02, 0.006], 8), red, 0), rig, "head"))
        for k in (1, -1):
            parts.append(stiff(finish(sweep("wattle", out([h(0.02 * k, 0.09, -0.05), h(0.024 * k, 0.09, -0.05 - 0.075 * big)]), [0.014, 0.022], 8), red, 0), rig, "head"))
    for s, k in (("l", 1), ("r", -1)):
        shank = sweep("shank", out([(0.09 * k, 0.068, 0.4), (0.09 * k, 0.03, 0.05)]), [0.021, 0.018], 8)
        parts.append(stiff(finish(shank, horn, 0), rig, f"shank_{s}"))
        for a in (-32, 0, 32, 180):
            r = math.radians(a)
            long = 0.13 if a != 180 else 0.07
            toe = sweep("toe", out([(0.09 * k, 0.03, 0.03), (0.09 * k + math.sin(r) * long, 0.03 + math.cos(r) * long, 0.012)]), [0.017, 0.008], 6)
            parts.append(stiff(finish(toe, horn, 0), rig, f"toe_{s}"))
        # The open wing: long feathers fan out from the hand, shorter ones trail from the arm.
        inner = [((k * (0.12 + 0.05 * i), 0.14 + 0.004 * i, 0.93 + 0.001 * i), (k * (0.14 + 0.055 * i), -0.22 - 0.006 * i, 0.93), 0.045) for i in range(11)]
        outer = []
        for i in range(10):
            t = i / 9
            a = math.radians(-82 + 96 * t)
            root = np.array((k * (0.62 + 0.16 * t), 0.17 - 0.01 * t, 0.94 + 0.002 * i))
            outer.append((root, root + np.array((k * math.cos(a), math.sin(a), 0)) * (0.4 + 0.34 * math.sin(t * 2.4)), 0.04))
        arm = [((k * 0.08, 0.17, 0.95), (k * 0.66, 0.2, 0.96), 0.06)]
        parts.append(stiff(quills("arm", [*inner, *arm], quill), rig, f"wing_{s}"))
        parts.append(stiff(quills("hand", outer, flight), rig, f"tip_{s}"))
    long, lift = kind["tail"]
    fan = []
    for i in range(7):
        a, b = math.radians((i - 3) * (7 if fowl else 9)), math.radians(lift - abs(i - 3) * (9 if fowl else 0))
        root = np.array((0.014 * (i - 3), -0.3, 0.92))
        fan.append((root, root + np.array((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b))) * long * (1 - 0.06 * abs(i - 3)), 0.05))
    parts.append(stiff(quills("tail", fan, flight), rig, "tail_1"))
    return rig, parts, f
