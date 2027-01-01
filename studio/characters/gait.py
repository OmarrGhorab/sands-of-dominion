"""How horses and camels move. There are no free recordings of them, so each gait is built from what is known about it:
the order the feet land in, how long each carries, and how far a stride goes. The legs then follow their feet."""
import math

import numpy as np

import motion

# When each foot lands (share of the stride), how long it carries, metres per stride, strides per second, how high feet
# are lifted, and how much the trunk rises and pitches (metres, degrees).
GAITS = {
    "walk": dict(land=dict(hl=0.0, fl=0.25, hr=0.5, fr=0.75), carry=0.62, stride=1.75, rate=0.9, lift=(0.13, 0.1), rise=(0.018, 2), pitch=(1.2, 1), nod=5),
    "trot": dict(land=dict(hl=0.0, fr=0.0, hr=0.5, fl=0.5), carry=0.44, stride=2.7, rate=1.4, lift=(0.24, 0.18), rise=(0.045, 2), pitch=(0.6, 2), nod=2),
    "gallop": dict(land=dict(hl=0.0, hr=0.12, fl=0.36, fr=0.5), carry=0.26, stride=4.9, rate=2.05, lift=(0.42, 0.34), rise=(0.07, 1), pitch=(5.5, 1), nod=9),
    "stand": dict(land=dict(hl=0.0, fl=0.0, hr=0.0, fr=0.0), carry=1.0, stride=0.0, rate=0.25, lift=(0, 0), rise=(0.004, 1), pitch=(0.3, 1), nod=3),
    # Head down to the grass and up again, by these angles of neck and head.
    "graze": dict(land=dict(hl=0.0, fl=0.0, hr=0.0, fr=0.0), carry=1.0, stride=0.0, rate=0.111, lift=(0, 0), rise=(0.004, 2), pitch=(0.3, 2), nod=1.5, bow=(98, 118, 42)),
    "pace": dict(land=dict(hl=0.0, fl=0.12, hr=0.5, fr=0.62), carry=0.6, stride=2.3, rate=0.85, lift=(0.16, 0.12), rise=(0.03, 2), pitch=(1.5, 1), nod=6),
    "rush": dict(land=dict(hl=0.0, fl=0.08, hr=0.5, fr=0.58), carry=0.36, stride=4.2, rate=1.6, lift=(0.34, 0.28), rise=(0.06, 2), pitch=(2.5, 2), nod=6),
}


def spin(v, a):
    """Turns (forward, up) the way a rotation by `a` around Blender's X does."""
    return np.array([v[0] * math.cos(a) + v[1] * math.sin(a), -v[0] * math.sin(a) + v[1] * math.cos(a)])


def angle(a, b):
    """The turn that takes direction a to b, for `spin`."""
    return math.atan2(a[1] * b[0] - a[0] * b[1], a @ b)


def two_links(start, end, rest_a, rest_b, bend):
    """Turns of two bones so that they reach from start to end; `bend` is the side the joint sticks out to."""
    la, lb = np.linalg.norm(rest_a), np.linalg.norm(rest_b)
    way = end - start
    far = np.clip(np.linalg.norm(way), abs(la - lb) + 0.02, (la + lb) * 0.9985)
    way = way / np.linalg.norm(way)
    along = (la * la + far * far - lb * lb) / (2 * far)
    joint = start + way * along + np.array([way[1], -way[0]]) * bend * math.sqrt(max(0, la * la - along * along))
    tip = start + way * far
    return angle(rest_a, joint - start), angle(rest_b, tip - joint), joint, tip


def ease(t):
    return t * t * (3 - 2 * t)


def gait(skeleton, name, count):
    """A loop of `count` frames on a horse or camel."""
    g = GAITS[name]
    flat = lambda bone: skeleton.head(bone)[1:] * [-1, 1]
    rest = {b: flat(b) for b in skeleton.names}
    turns = np.zeros((count, len(skeleton.names)))
    hips = np.tile(skeleton.head("pelvis"), (count, 1))
    half = g["stride"] * g["carry"] / 2
    fast = name in ("gallop", "rush")
    for f in range(count):
        t = f / count
        a = {}
        rise, pitch = (size * math.sin(2 * math.pi * (t * times + shift)) for (size, times), shift in ((g["rise"], 0.62), (g["pitch"], 0.9 if fast else 0.2)))
        pitch = math.radians(pitch)
        a["pelvis"] = pitch * 1.15
        a["spine"] = pitch * 0.55
        a["chest"] = pitch * 0.35
        nod = math.radians(g["nod"]) * math.sin(2 * math.pi * (t * (1 if fast else 2) + 0.1))
        reach = math.radians(16 if fast else 0)
        a["neck_1"], a["neck_2"], a["head"] = pitch * 0.2 + nod * 0.5 + reach * 0.7, nod * 0.8 + reach, nod * 0.5 + reach * 0.55
        if "bow" in g:
            down = ease(np.clip((t - 0.04) / 0.16, 0, 1)) * ease(np.clip((0.97 - t) / 0.15, 0, 1))
            a["chest"] += math.radians(7) * down
            for bone, much in zip(("neck_1", "neck_2", "head"), g["bow"]):
                a[bone] += math.radians(much) * down
            # Tearing at the grass.
            a["head"] += math.radians(4) * down * math.sin(2 * math.pi * t * 13)
        wave = math.sin(2 * math.pi * (t + 0.3))
        up = math.radians(38 if fast else 4)
        a["tail_1"], a["tail_2"], a["tail_3"] = up + 0.1 * wave, up * 0.9 + 0.16 * math.sin(2 * math.pi * (t + 0.15)), up * 0.8 + 0.22 * math.sin(2 * math.pi * t)
        # Where the trunk carries the legs.
        hips[f, 2] += rise - (0.05 if fast else 0.012 if g["stride"] else 0.0)
        base = np.array([-hips[f, 1], hips[f, 2]])
        at = {"pelvis": base}
        for bone, parent in (("spine", "pelvis"), ("chest", "spine")):
            at[bone] = at[parent] + spin(rest[bone] - rest[parent], a[parent])
        for leg, land in g["land"].items():
            front, side = leg[0] == "f", leg[1]
            own = (t - land) % 1.0
            high = g["lift"][0 if front else 1]
            if own < g["carry"]:
                along, lift, fold = half * (1 - 2 * own / g["carry"]), 0.0, 0.0
                fold = 0.25 * max(0.0, (own / g["carry"] - 0.8) / 0.2) if g["stride"] else 0.0
            else:
                u = (own - g["carry"]) / (1 - g["carry"])
                along = -half + 2 * half * ease(min(1, u * 1.04))
                lift = high * math.sin(math.pi * min(1, u ** 0.8)) ** 1.1
                fold = 0.25 + 0.9 * math.sin(math.pi * min(1, u * 1.25)) if u < 0.8 else 0.25 * (1 - (u - 0.8) / 0.2)
                fold = max(0.0, fold if u < 0.8 else fold)
            share = along / 0.6
            names = ("scapula_", "humerus_", "radius_", "cannon_", "pastern_", "hoof_") if front else (None, "femur_", "tibia_", "shank_", "ankle_", "toe_")
            b = [n + side if n else None for n in names]
            if front:
                a[b[0]] = a["chest"] - math.radians(11) * share - math.radians(4) * lift / max(high, 1e-6) * (high > 0)
                top = at["chest"] + spin(rest[b[0]] - rest["chest"], a["chest"])
                point = top + spin(rest[b[1]] - rest[b[0]], a[b[0]])
                a[b[1]] = a[b[0]] - math.radians(17) * share - math.radians(22) * (lift / high if high else 0)
                start = point + spin(rest[b[2]] - rest[b[1]], a[b[1]])
            else:
                top = at["pelvis"] + spin(rest[b[1]] - rest["pelvis"], a["pelvis"])
                a[b[1]] = a["pelvis"] - math.radians(20) * share - math.radians(20) * (lift / high if high else 0)
                start = top + spin(rest[b[2]] - rest[b[1]], a[b[1]])
            # The foot, and from it the fetlock.
            tilt = math.radians(70) * fold
            ground = np.array([rest[b[5]][0] + along, rest[b[5]][1] + lift])
            a[b[5]] = tilt
            a[b[4]] = tilt * 0.9 - (0.0 if fold else math.radians(14) * max(0.0, math.sin(math.pi * own / g["carry"])) * (g["stride"] > 0))
            fetlock = ground - spin(rest[b[5]] - rest[b[4]], a[b[4]])
            a[b[2]], a[b[3]], _, _ = two_links(start, fetlock, rest[b[3]] - rest[b[2]], rest[b[4]] - rest[b[3]], 1 if front else -1)
        turns[f] = [a[n] for n in skeleton.names]
    matrices = motion.turn("X", turns)
    return motion.Clip(skeleton, matrices, hips, g["rate"] * count, g["stride"], True)


def riding(clip, skeleton, grip, spine, place, sway=0.5):
    """The rider's loop: seated on the animal's `spine`, the body going along with it. Returns (clip, world matrices)."""
    frames = clip.matrices()[:, clip.skeleton.index["spine"]]
    turns = np.tile(grip, (len(clip), 1, 1, 1))
    pitch = np.arctan2(frames[:, 2, 1], frames[:, 1, 1])
    for name, share in (("spine_01", 0.4), ("spine_02", 0.75), ("spine_03", 1.0)):
        give = motion.turn("X", -pitch * share - sway * 0.05 * share * np.sin(2 * np.pi * np.arange(len(clip)) / len(clip)))
        for i, n in enumerate(skeleton.names):
            top = {"spine_01": ("spine_01",), "spine_02": ("spine_02",), "spine_03": None}[name]
            if (top and n in top) or (top is None and not n.startswith(("pelvis", "spine_01", "spine_02", "thigh", "calf", "foot", "ball", "Root"))):
                turns[:, i] = give @ turns[:, i]
    hips = np.tile(skeleton.head("pelvis"), (len(clip), 1))
    made = motion.Clip(skeleton, turns, hips, clip.rate, clip.stride, True)
    return made, frames @ np.array(place)
