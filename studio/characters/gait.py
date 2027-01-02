"""How horses and camels move. There are no free recordings of them, so each gait is built from what is known about it:
the order the feet land in, how long each carries, and how far a stride goes. The legs then follow their feet."""
import math

import numpy as np
from scipy.interpolate import PchipInterpolator

import motion

# When each foot lands (share of the stride), how long it carries, metres per stride, strides per second, how high feet
# are lifted, and how much the trunk rises and pitches (metres, degrees).
GAITS = {
    "walk": dict(land=dict(hl=0.0, fl=0.25, hr=0.5, fr=0.75), carry=0.62, stride=1.75, rate=0.9, lift=(0.13, 0.1), rise=(0.018, 2), pitch=(1.2, 1), nod=5),
    "trot": dict(land=dict(hl=0.0, fr=0.0, hr=0.5, fl=0.5), carry=0.44, stride=2.7, rate=1.4, lift=(0.24, 0.18), rise=(0.045, 2), pitch=(0.6, 2), nod=2),
    "gallop": dict(land=dict(hl=0.0, hr=0.12, fl=0.36, fr=0.5), carry=0.26, stride=4.9, rate=2.05, lift=(0.42, 0.34), rise=(0.07, 1), pitch=(5.5, 1), nod=9),
    "stand": dict(land=dict(hl=0.0, fl=0.0, hr=0.0, fr=0.0), carry=1.0, stride=0.0, rate=0.25, lift=(0, 0), rise=(0.004, 1), pitch=(0.3, 1), nod=3),
    # Head down to the grass and up again: the way neck and head then point, in degrees above the level.
    "graze": dict(land=dict(hl=0.0, fl=0.0, hr=0.0, fr=0.0), carry=1.0, stride=0.0, rate=0.111, lift=(0, 0), rise=(0.004, 2), pitch=(0.3, 2), nod=1.5, bow=(-48, -64, -90)),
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


def gait(skeleton, name, count, size=1.0):
    """A loop of `count` frames on a horse or camel, or on an animal `size` times as tall as a horse."""
    g = GAITS[name]
    flat = lambda bone: skeleton.head(bone)[1:] * [-1, 1]
    rest = {b: flat(b) for b in skeleton.names}
    turns = np.zeros((count, len(skeleton.names)))
    hips = np.tile(skeleton.head("pelvis"), (count, 1))
    half = g["stride"] * size * g["carry"] / 2
    fast = name in ("gallop", "rush")
    far = bowed(skeleton, rest, g["bow"]) if "bow" in g else 0
    for f in range(count):
        t = f / count
        a = {}
        rise, pitch = (much * math.sin(2 * math.pi * (t * times + shift)) for (much, times), shift in ((g["rise"], 0.62), (g["pitch"], 0.9 if fast else 0.2)))
        pitch = math.radians(pitch)
        a["pelvis"] = pitch * 1.15
        a["spine"] = pitch * 0.55
        a["chest"] = pitch * 0.35
        nod = math.radians(g["nod"]) * math.sin(2 * math.pi * (t * (1 if fast else 2) + 0.1))
        reach = math.radians(16 if fast else 0)
        a["neck_1"], a["neck_2"], a["head"] = pitch * 0.2 + nod * 0.5 + reach * 0.7, nod * 0.8 + reach, nod * 0.5 + reach * 0.55
        if "bow" in g:
            down = ease(np.clip((t - 0.04) / 0.16, 0, 1)) * ease(np.clip((0.97 - t) / 0.15, 0, 1))
            a["chest"] += math.radians(far[0]) * down
            for bone, much in zip(("neck_1", "neck_2", "head"), far[1:]):
                a[bone] += much * down
            # Tearing at the grass.
            a["head"] += math.radians(4) * down * math.sin(2 * math.pi * t * 13)
        wave = math.sin(2 * math.pi * (t + 0.3))
        up = math.radians(38 if fast else 4)
        a["tail_1"], a["tail_2"], a["tail_3"] = up + 0.1 * wave, up * 0.9 + 0.16 * math.sin(2 * math.pi * (t + 0.15)), up * 0.8 + 0.22 * math.sin(2 * math.pi * t)
        # Where the trunk carries the legs.
        hips[f, 2] += (rise - (0.05 if fast else 0.012 if g["stride"] else 0.0)) * size
        at = trunk(a, rest, hips[f])
        for leg, land in g["land"].items():
            own = (t - land) % 1.0
            high = g["lift"][0 if leg[0] == "f" else 1] * size
            if own < g["carry"]:
                along, lift = half * (1 - 2 * own / g["carry"]), 0.0
                fold = 0.25 * max(0.0, (own / g["carry"] - 0.8) / 0.2) if g["stride"] else 0.0
            else:
                u = (own - g["carry"]) / (1 - g["carry"])
                along = -half + 2 * half * ease(min(1, u * 1.04))
                lift = high * math.sin(math.pi * min(1, u ** 0.8)) ** 1.1
                fold = 0.25 + 0.9 * math.sin(math.pi * min(1, u * 1.25)) if u < 0.8 else 0.25 * (1 - (u - 0.8) / 0.2)
                fold = max(0.0, fold)
            sink = 14 * max(0.0, math.sin(math.pi * own / g["carry"])) if g["stride"] and not fold else 0.0
            step(a, at, rest, leg, along, lift, fold, lift / high if high else 0.0, size, sink)
        turns[f] = [a[n] for n in skeleton.names]
    matrices = motion.turn("X", turns)
    return motion.Clip(skeleton, matrices, hips, g["rate"] * count, g["stride"] * size, True)


def bowed(skeleton, rest, ways):
    """How far chest (degrees), neck and head (radians) turn until the mouth is at the grass, or as near as the neck allows."""
    mouth = skeleton.tails[skeleton.index["head"]][1:] * [-1, 1]
    bones = [("neck_1", rest["neck_2"]), ("neck_2", rest["head"]), ("head", mouth)]
    whole = [angle(tip - rest[b], np.array([math.cos(math.radians(w)), math.sin(math.radians(w))])) for (b, tip), w in zip(bones, ways)]
    for share in np.linspace(0.3, 1.0, 36):
        place = rest["chest"] + spin(rest["neck_1"] - rest["chest"], math.radians(7))
        for (b, tip), a in zip(bones, whole):
            place = place + spin(tip - rest[b], a * share)
        if place[1] < 0.07:
            break
    return [7 if place[1] < 0.12 else 15, *(a * share for a in whole)]


def trunk(a, rest, hips):
    """Where pelvis, spine and chest are, as (forward, up)."""
    at = {"pelvis": np.array([-hips[1], hips[2]])}
    for bone, parent in (("spine", "pelvis"), ("chest", "spine")):
        at[bone] = at[parent] + spin(rest[bone] - rest[parent], a[parent])
    return at


def step(a, at, rest, leg, along, lift, fold, bent, size=1.0, sink=0.0):
    """Turns the bones of one leg so that its foot is `along` ahead of where it stands at rest and `lift` above the ground."""
    front, side = leg[0] == "f", leg[1]
    share = along / (0.6 * size)
    names = ("scapula_", "humerus_", "radius_", "cannon_", "pastern_", "hoof_") if front else (None, "femur_", "tibia_", "shank_", "ankle_", "toe_")
    b = [n + side if n else None for n in names]
    if front:
        a[b[0]] = a["chest"] - math.radians(11) * share - math.radians(4) * bent
        top = at["chest"] + spin(rest[b[0]] - rest["chest"], a["chest"])
        point = top + spin(rest[b[1]] - rest[b[0]], a[b[0]])
        a[b[1]] = a[b[0]] - math.radians(17) * share - math.radians(22) * bent
        start = point + spin(rest[b[2]] - rest[b[1]], a[b[1]])
    else:
        top = at["pelvis"] + spin(rest[b[1]] - rest["pelvis"], a["pelvis"])
        a[b[1]] = a["pelvis"] - math.radians(20) * share - math.radians(20) * bent
        start = top + spin(rest[b[2]] - rest[b[1]], a[b[1]])
    # The foot, and from it the fetlock.
    tilt = math.radians(70) * fold
    ground = np.array([rest[b[5]][0] + along, rest[b[5]][1] + lift])
    a[b[5]] = tilt
    a[b[4]] = tilt * 0.9 - math.radians(sink)
    fetlock = ground - spin(rest[b[5]] - rest[b[4]], a[b[4]])
    a[b[2]], a[b[3]], _, _ = two_links(start, fetlock, rest[b[3]] - rest[b[2]], rest[b[4]] - rest[b[3]], 1 if front else -1)


def moments(skeleton, plan, seconds, rate, size=1.0):
    """A movement on the spot from a few moments, as the blows of people in clips.py: how far the trunk is raised (metres)
    and pitched, where forefeet and hind feet are (ahead, up, how much folded), and the angles of neck and tail."""
    flat = lambda bone: skeleton.head(bone)[1:] * [-1, 1]
    rest = {b: flat(b) for b in skeleton.names}
    times = [t for t, _ in plan]
    fields = dict(hips=(0, 0), pitch=0, arch=0, fore=(0, 0, 0), hind=(0, 0, 0), neck=(0, 0, 0), tail=(4, 4, 4), paw=0)
    tracks = {k: PchipInterpolator(times, np.array([np.atleast_1d(m.get(k, v)) for _, m in plan], float)) for k, v in fields.items()}
    count = round(seconds * rate)
    turns, hips = np.zeros((count, len(skeleton.names))), np.tile(skeleton.head("pelvis"), (count, 1))
    for f in range(count):
        now = {k: track(min(f / rate, times[-1])) for k, track in tracks.items()}
        a = {"pelvis": math.radians(now["pitch"][0]), "spine": math.radians(now["pitch"][0] + now["arch"][0] * 0.5), "chest": math.radians(now["pitch"][0] + now["arch"][0])}
        for i, bone in enumerate(("neck_1", "neck_2", "head")):
            a[bone] = math.radians(now["neck"][i])
        for i, bone in enumerate(("tail_1", "tail_2", "tail_3")):
            a[bone] = math.radians(now["tail"][i])
        hips[f] += np.array([0, -now["hips"][0], now["hips"][1]]) * size
        at = trunk(a, rest, hips[f])
        for leg in ("fl", "fr", "hl", "hr"):
            along, lift, fold = now["fore" if leg[0] == "f" else "hind"]
            # One paw strikes ahead of the other.
            reach = now["paw"][0] * (1 if leg == "fr" else -0.4) if leg[0] == "f" else 0
            step(a, at, rest, leg, (along + reach) * size, max(0, lift) * size, fold, min(1, lift * 2), size)
        turns[f] = [a[n] for n in skeleton.names]
    return motion.Clip(skeleton, motion.turn("X", turns), hips, rate)


# Lying on the belly: the turn of every bone of a leg, for paws that reach ahead and for hooves that are tucked in.
PAWS = dict(scapula_=-14, humerus_=-6, radius_=-80, cannon_=-78, pastern_=-38, hoof_=0, femur_=-26, tibia_=54, shank_=-94, ankle_=-42, toe_=0)
HOOVES = dict(scapula_=-10, humerus_=-4, radius_=-88, cannon_=84, pastern_=100, hoof_=110, femur_=-30, tibia_=52, shank_=-84, ankle_=-60, toe_=-20)


def lying(skeleton, paws, count, size=1.0, girth=0.1):
    """Resting on the belly, the head up, breathing. `girth` is how far the lowest joints stay off the ground."""
    flat = lambda bone: skeleton.head(bone)[1:] * [-1, 1]
    rest = {b: flat(b) for b in skeleton.names}
    legs = PAWS if paws else HOOVES
    # The elbow carries the front, the knee the back.
    a = {"pelvis": 0.0, "spine": 0.0, "chest": 0.0}
    low = lambda bones, start: start + sum((spin(rest[t] - rest[b], math.radians(legs[b[:-1]])) for b, t in zip(bones, bones[1:])), np.zeros(2))
    elbow = low(("scapula_l", "humerus_l", "radius_l"), rest["scapula_l"])[1]
    knee = low(("femur_l", "tibia_l"), rest["femur_l"])[1]
    sink = (elbow + knee) / 2 - girth
    tip = math.atan2(elbow - knee, rest["scapula_l"][0] - rest["femur_l"][0])
    # The tail along the ground, unless it stands up anyway.
    tails = [rest["tail_1"], rest["tail_2"], rest["tail_3"], skeleton.tails[skeleton.index["tail_3"]][1:] * [-1, 1]]
    back = [angle(q - p, np.array([-math.cos(d), -math.sin(d)])) if tails[1][1] < tails[0][1] else 0.0 for p, q, d in zip(tails, tails[1:], np.radians((38, 12, 0)))]
    turns, hips = np.zeros((count, len(skeleton.names))), np.tile(skeleton.head("pelvis"), (count, 1))
    for f in range(count):
        wave = 2 * math.pi * f / count
        for bone in ("pelvis", "spine", "chest"):
            a[bone] = tip + math.radians(0.5) * math.sin(wave * 2)
        look = math.radians(4) * math.sin(wave)
        a["neck_1"], a["neck_2"], a["head"] = look - 0.1, look * 1.3 - 0.1, look
        for i, bone in enumerate(("tail_1", "tail_2", "tail_3")):
            a[bone] = back[i] + 0.06 * math.sin(wave * 2 + i)
        for bone, bent in legs.items():
            a[bone + "l"] = a[bone + "r"] = math.radians(bent)
        hips[f, 2] -= sink + 0.004 * size * math.sin(wave * 2)
        turns[f] = [a[n] for n in skeleton.names]
    return motion.Clip(skeleton, motion.turn("X", turns), hips, count / 6.0)


def fowl(skeleton, name, count, low=0.12):
    """Birds: they walk with the head held still over each step, peck, flap and glide."""
    flat = lambda bone: skeleton.head(bone)[1:] * [-1, 1]
    rest = {b: flat(b) for b in skeleton.names}
    turns = np.tile(np.eye(3), (count, len(skeleton.names), 1, 1))
    hips = np.tile(skeleton.head("pelvis"), (count, 1))
    flying = name in ("fly", "glide")
    stride, rate = {"walk": (0.72, 1.7), "run": (1.5, 2.6)}.get(name, (0.0, 0.4))
    for f in range(count):
        t = f / count
        a = {b: 0.0 for b in skeleton.names}
        if flying:
            a["pelvis"] = a["chest"] = a["tail_1"] = math.radians(6)
            a["neck_1"], a["neck_2"], a["head"] = math.radians(58), math.radians(62), math.radians(4)
            for s in "lr":
                a[f"femur_{s}"], a[f"shank_{s}"], a[f"toe_{s}"] = math.radians(70), math.radians(95), math.radians(120)
            beat = math.sin(2 * math.pi * t) if name == "fly" else 0.12 * math.sin(2 * math.pi * t)
            hips[f, 2] += -0.05 * beat
        else:
            hips[f, 2] -= low + (0.05 if name == "run" else 0)
            lean = math.radians(12 if name == "run" else 0)
            down = ease(np.clip((t - 0.06) / 0.08, 0, 1)) * ease(np.clip((0.94 - t) / 0.08, 0, 1)) if name == "peck" else 0
            dab = down * (0.5 + 0.5 * math.cos(2 * math.pi * t * 7)) if name == "peck" else 0
            a["pelvis"] = a["chest"] = lean + math.radians(38) * down
            a["tail_1"] = a["pelvis"]
            # Quick turns of the head, then still again.
            glance = 0.0 if name in ("walk", "run", "peck") else math.radians(10) * (ease(np.clip((t - 0.3) / 0.03, 0, 1)) - ease(np.clip((t - 0.7) / 0.03, 0, 1)))
            bob = math.radians(13) * math.sin(4 * math.pi * t) if stride else 0
            a["neck_1"], a["neck_2"] = lean + bob + math.radians(88) * down + math.radians(10) * dab, lean - bob * 0.5 + math.radians(104) * down + math.radians(16) * dab
            a["head"] = glance + math.radians(62) * down
            base = np.array([-hips[f, 1], hips[f, 2]])
            for s, land in (("l", 0.0), ("r", 0.5)):
                own, along, lift = (t - land) % 1.0, 0.0, 0.0
                if stride:
                    half = stride * 0.3
                    if own < 0.6:
                        along = half * (1 - 2 * own / 0.6)
                    else:
                        u = (own - 0.6) / 0.4
                        along, lift = -half + 2 * half * ease(u), 0.15 * math.sin(math.pi * u)
                top = base + spin(rest[f"femur_{s}"] - rest["pelvis"], a["pelvis"])
                foot = rest[f"toe_{s}"] + [along, lift]
                a[f"femur_{s}"], a[f"shank_{s}"], _, _ = two_links(top, foot, rest[f"shank_{s}"] - rest[f"femur_{s}"], rest[f"toe_{s}"] - rest[f"shank_{s}"], -1)
                a[f"toe_{s}"] = math.radians(50) * lift / 0.15 if lift else 0.0
        for i, bone in enumerate(skeleton.names):
            turns[f, i] = motion.turn("X", np.array(a[bone]))
        if flying:
            for s, k in (("l", 1), ("r", -1)):
                fold = 0.0 if name == "glide" else max(0.0, -math.cos(2 * math.pi * t)) * 0.35
                arm = motion.turn("Y", np.array(-k * (0.12 + 0.62 * beat))) @ turns[f, skeleton.index["chest"]]
                turns[f, skeleton.index[f"wing_{s}"]] = arm
                turns[f, skeleton.index[f"tip_{s}"]] = motion.turn("Y", np.array(-k * (0.05 + 0.75 * math.sin(2 * math.pi * t - 0.9) * (1 if name == "fly" else 0.1)))) @ motion.turn("Z", np.array(-k * fold)) @ turns[f, skeleton.index["chest"]]
    clip = motion.Clip(skeleton, turns, hips, rate * count, stride)
    return clip, flying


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
