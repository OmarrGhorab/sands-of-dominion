"""The rulers of the game, as the interface shows them: half-length portraits in front of a plain wall.
Usage: python rulers.py <out folder> [name...] [--samples 24]"""
import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import ConvexHull

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import face as faces
import gear
import look
import pose
from cloth import attribute, drape, finish, folds, piping, rigid, smoothstep, tunic, under, weave
from headgear import ball, circlet, coif, gem, headcloth, helmet, mesh_object, skull, turban
from roster import EMPTY, GOLD, Wardrobe, base

# What a picture is cut to, and how much larger it is drawn.
SIZE, LARGE = (480, 620), 1.5


# Name and looks, for the portraits, the riders and the prisoners alike.
WHO = {
    "player": ("zahra", dict(male=0.0, age=0.48, face="fair", mood="calm", brow=8, skin=("young", 0.38), muscle=0.35, weight=0.38, height=0.55, african=0.12, hair=0, kohl=0.75)),
    "falcon": ("rashid", dict(age=0.62, face="falcon", mood="stern", brow=5, skin=("middleage", 0.48), muscle=0.6, weight=0.36, height=0.62, hair=0.034, grey=0.03)),
    "architect": ("idris", dict(age=0.9, face="long", mood="calm", brow=5, skin=("old", 0.35), muscle=0.35, weight=0.42, height=0.55, hair=0.1, grey=0.6, color=(0.33, 0.31, 0.28))),
    "merchant": ("jalal", dict(age=0.64, face="round", mood="calm", brow=9, skin=("middleage", 0.38), muscle=0.45, weight=0.72, height=0.5, hair=0.014, grey=0.06)),
    "scorpion": ("nahar", dict(age=0.52, face="lean", mood="squint", brow=5, skin=("young", 0.62), muscle=0.55, weight=0.34, height=0.58, african=0.25, hair=0, kohl=0.8)),
    "iron_regent": ("aldric", dict(age=0.72, face="broad", mood="stern", brow=5, skin=("middleage", 0.06), muscle=0.8, weight=0.5, height=0.68, african=0.0, hair=0.045, grey=0.34, color=(0.06, 0.038, 0.022))),
    "sand_queen": ("tamira", dict(male=0.0, age=0.5, face="fair", mood="calm", brow=8, skin=("young", 0.74), muscle=0.3, weight=0.36, height=0.6, african=0.4, hair=0, kohl=0.7)),
}


def dye(name, color, **how):
    return fabric.cloth(name, color, **{"dust": 0.12, **how})


def riches():
    return {
        "gold": fabric.steel("gold", (0.8, 0.47, 0.14), 0.2, 0.04, 0.08),
        "pearl": fabric.plain("pearl", (0.72, 0.66, 0.56), 0.18),
        "ruby": fabric.plain("ruby", (0.2, 0.004, 0.01), 0.06),
        "turquoise": fabric.plain("turquoise", (0.02, 0.24, 0.24), 0.16),
    }


def collar(frame, layers):
    """Where a cloak lies: a line around the neck over the shoulders. `angle` 0 is the front."""
    below = under(layers, False)
    def line(angle):
        x, y = 0.15 * math.sin(angle), 0.005 - 0.1 * math.cos(angle)
        hit = below.ray_cast(Vector((x, y, frame.neck + 0.12)), Vector((0, 0, -1)))[0]
        return np.array([x, y, (hit.z if hit else frame.shoulder) + 0.016])
    return line


def mantle(frame, material, layers, trim=0.05, seed=3, open_=26):
    """A cloak over both shoulders that stays open in front."""
    return drape(frame, material, collar(frame, layers), (open_, 360 - open_), 0.62, "mantle", layers, slack=1.0, pleats=9, seed=seed, trim=trim, gap=0.026, taut=0.5, head=False, bones=lambda co: {"spine_03": np.ones(len(co))})


def fur(frame, layers, color, open_=0.34, thick=0.036, count=42000, seed=4):
    """A wolf's pelt around the neck."""
    rng, line = np.random.default_rng(seed), collar(frame, layers)
    angles = np.linspace(open_, 2 * math.pi - open_, 90)
    spine = np.array([line(a) for a in angles])
    for _ in range(6):
        spine[1:-1] = (spine[:-2] + 2 * spine[1:-1] + spine[2:]) / 4
    ends = np.sin(np.linspace(0, math.pi, len(angles))) ** 0.3
    roll = gear.sweep("pelt", spine, thick * 0.8 * ends.clip(0.3), 14)
    rigid(finish(roll, fabric.plain("hide", color, 0.95), 0), frame, "spine_03")
    at, around = rng.uniform(0, len(angles) - 1.001, count), rng.uniform(0, 2 * math.pi, count)
    i, part = at.astype(int), (at % 1)[:, None]
    middle = spine[i] * (1 - part) + spine[i + 1] * part
    away = middle * [1, 1, 0]
    away /= np.linalg.norm(away, axis=1)[:, None]
    out = away * np.cos(around)[:, None] + np.array([0, 0, 1]) * np.sin(around)[:, None]
    tufts = np.stack([np.sin(middle @ w + around * 2 + p) for w, p in zip(rng.normal(0, 120, (3, 3)), rng.uniform(0, 6, 3))], 1)
    way = out * 0.8 + away * 0.35 + [0, 0, -0.75] + tufts * 0.28 + rng.normal(0, 0.16, (count, 3))
    way /= np.linalg.norm(way, axis=1)[:, None]
    long = (rng.uniform(0.02, 0.042, count) * ends[i].clip(0.4))[:, None]
    root = middle + out * thick * 0.74 * ends[i].clip(0.3)[:, None]
    points = np.stack([root + way * long * t + np.array([0, 0, -0.35]) * long * t ** 2 for t in (0, 0.35, 0.7, 1)], 1)
    # Named like something worn, or it would be groomed away like hair under a hat.
    faces.strands(frame.body, "pelt", points, faces.hair_material(color, 0.3), 0.0003, "spine_03").name = "fur"


def strung(frame, layers, material, drop, size, count, pendant=()):
    """Beads on a string around the neck, and what hangs from its middle: (stone, setting)."""
    below, places = under(layers, False), []
    for t in np.linspace(-1, 1, count):
        x, z = 0.088 * math.sin(t * math.pi / 2), frame.neck + 0.005 - drop * (1 - abs(t) ** 2.2)
        hit = below.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0]
        if hit:
            places.append(np.array([x, hit.y - size * 0.8, z]))
    beads = [ball(p, size, material, 12) for p in places]
    if pendant:
        beads += gem(min(places, key=lambda p: p[2]) + [0, -0.004, -0.02], *pendant, 1.3)
    for bead in beads:
        rigid(bead, frame, "spine_03")


def muffler(frame, material, seed=2):
    """A cloth wound tightly around nose, cheeks and throat. It bridges every hollow, as the veil of a soldier, which
    follows the face, does not: seen from this near, that one shows the nose as a ball."""
    (_, cy, _), _, _, top = skull(frame)
    low, high = frame.neck - 0.03, top - 0.131
    planes = ConvexHull(frame.skin[(frame.skin[:, 2] > low - 0.01) & (frame.skin[:, 2] < high + 0.012) & (np.abs(frame.skin[:, 0]) < 0.14)]).equations
    a, z = np.meshgrid(np.linspace(0, 2 * math.pi, 180, endpoint=False), np.linspace(low, high, 80))
    away = np.stack([np.sin(a), -np.cos(a), np.zeros_like(a)], -1)
    slope = away @ planes[:, :3].T
    with np.errstate(divide="ignore", invalid="ignore"):
        reach = np.where(slope > 1e-6, -(z[..., None] * planes[:, 2] + cy * planes[:, 1] + planes[:, 3]) / slope, np.inf).min(-1)
    # The folds sag in front, and deepen where nothing holds the cloth.
    sag = np.stack([np.sin(a) * 0.1, np.cos(a) * 0.03, z + 0.035 * np.cos(a)], -1).reshape(-1, 3)
    crease = folds(sag, seed, 0.034, (0.22, 0.5, 1.0)).reshape(a.shape) * (0.0022 + 0.007 * smoothstep(top - 0.17, top - 0.24, z))
    points = np.stack([np.zeros_like(a), np.full_like(a, cy), z], -1) + away * (gaussian_filter(reach, (3, 3), mode=("nearest", "wrap")) + 0.008 + crease)[..., None]
    rows, around = a.shape
    made = mesh_object("muffler", points.reshape(-1, 3), [(i * around + j, i * around + (j + 1) % around, (i + 1) * around + (j + 1) % around, (i + 1) * around + j) for i in range(rows - 1) for j in range(around)])
    attribute(made, "edge", np.full(a.size, 2.0))
    weave(made, a.ravel() * 0.1, z.ravel(), np.full(a.size, 0.2 * math.pi))
    return [rigid(piping(made, material, 0.003), frame, "head"), rigid(finish(made, material, 0.002), frame, "head")]


def plume(frame, at, dark, light, long=0.15):
    """A falcon's feather: barbs at both sides of a shaft that bends back, barred dark and light."""
    rng = np.random.default_rng(9)
    shaft = lambda t: at + np.stack([0.02 * t, 0.05 * t ** 2, 0.016 + long * t], -1)
    for tone, bars in ((dark, lambda t: np.sin(t * 34) > -0.35), (light, lambda t: np.sin(t * 34) <= -0.35)):
        t = rng.uniform(0.06, 1, 5200)
        t = t[bars(t)]
        side = rng.choice([-1.0, 1.0], len(t))
        wide = 0.021 * np.sin(np.pi * np.minimum(1, t * 0.86 + 0.14)) ** 0.6 * rng.uniform(0.9, 1.05, len(t))
        way = np.stack([side * wide, 0.004 + rng.normal(0, 0.0012, len(t)), wide * 1.1], 1)
        root = shaft(t)
        faces.strands(frame.body, "plume", np.stack([root + way * s + np.array([0, 0, 0.35]) * wide[:, None] * s ** 2 for s in (0, 0.4, 0.75, 1)], 1), faces.hair_material(tone, 0.0), 0.00042).name = "feather"
    line = np.linspace(-0.05, 0.98, 20)
    rigid(finish(gear.sweep("shaft", shaft(line), 0.0011 * (1.1 - line * 0.8), 6), fabric.plain("quill", (0.5, 0.42, 0.3), 0.5), 0), frame, "head")


def spectacles(frame, name, metal):
    marks = faces.Landmarks(frame.body, bpy.data.objects[f"{name}.eyes"])
    ahead = marks.eye[1][1] - 0.026
    ring = lambda at, r: [at + np.array([r * math.cos(a), 0.0, r * math.sin(a) * 0.94]) for a in np.linspace(0, 2 * math.pi, 49)]
    parts = [[marks.eye[k] * [1, 0, 1] + [0, ahead, -0.002] for k in (1, -1)]]
    rims = [gear.sweep("rim", ring(at, 0.0215), [0.0013] * 49, 8) for at in parts[0]]
    inner = parts[0][0][0] - 0.0215
    bridge = gear.sweep("bridge", [(inner * math.cos(a), ahead - 0.002 * math.sin(a), parts[0][0][2] + 0.005 + 0.007 * math.sin(a)) for a in np.linspace(0, math.pi, 13)], [0.0013] * 13, 8)
    arms = [gear.sweep("arm", [(k * (abs(at[0]) + 0.0215), ahead, at[2] + 0.003), (k * 0.074, marks.ear[1] - 0.03, at[2] + 0.008), (k * 0.08, marks.ear[1], at[2] + 0.004)], [0.0011] * 3, 6) for k, at in zip((1, -1), parts[0])]
    for part in [*rims, bridge, *arms]:
        rigid(finish(part, metal, 0), frame, "head")


def zahra_head(f, r, layers):
    """A blue scarf, and a circlet with a turquoise."""
    under_scarf = coif(f, dye("under_scarf", (0.012, 0.02, 0.05)), name="under_scarf", layers=layers[:1], face=0.064, tall=1.42, out=0.006, over=0.012, low=f.neck - 0.05)
    headcloth(f, dye("scarf", (0.022, 0.06, 0.2), trim=GOLD), r["gold"], layers=[*layers, under_scarf[1]], seed=6, open_=54, sides=0.5, back=0.6, fillet=True)
    _, front = circlet(f, r["gold"], f.top - 0.074, lambda a: 0.016 + 0.014 * math.exp(-(a / 0.17) ** 2), out=0.0275)
    for part in gem(front + [0, 0, 0.013], r["turquoise"], r["gold"], 0.95):
        rigid(part, f, "head")


def player(w, r):
    """Zahra al-Nadir, whom the player rules as."""
    f = base(WHO["player"][0], **WHO["player"][1])
    robe = f.wear(tunic(f, dye("robe", (0.17, 0.016, 0.014), trim=GOLD), hem=f.crotch, seed=2, trim=0.04))
    zahra_head(f, r, robe[:1])
    return f, dict(wall=(0.2, 0.13, 0.055))


def rashid_head(f, r, _):
    """A turban with a ruby and a falcon's feather."""
    wound = turban(f, dye("sash", (0.52, 0.43, 0.3)), wraps=10, fat=0.03, size=0.82, jewel=(r["ruby"], r["gold"]))
    plume(f, next(np.mean([v.co for v in part.data.vertices], 0) for part in wound if part.data.materials[0] == r["ruby"]), (0.05, 0.028, 0.014), (0.42, 0.33, 0.22))


def falcon(w, r):
    """Rashid al-Saqr, the Falcon."""
    f = base(WHO["falcon"][0], **WHO["falcon"][1])
    robe = f.wear(tunic(f, dye("robe", (0.1, 0.016, 0.012), trim=GOLD), hem=f.crotch, seed=14, trim=0.045))
    mantle(f, dye("cloak", (0.34, 0.22, 0.11), trim=(0.3, 0.04, 0.03)), robe[:1], seed=5)
    rashid_head(f, r, robe[:1])
    return f, dict(wall=(0.25, 0.12, 0.045))


def idris_head(f, r, _):
    """A scholar's turban, and spectacles."""
    turban(f, dye("sash", (0.66, 0.62, 0.53)), wraps=10, fat=0.03, size=0.84)
    spectacles(f, "idris", r["gold"])


def architect(w, r):
    """Master Idris, the builder."""
    f = base(WHO["architect"][0], **WHO["architect"][1])
    robe = f.wear(tunic(f, dye("robe", (0.46, 0.4, 0.3), trim=(0.05, 0.14, 0.14)), hem=f.crotch, seed=33, trim=0.035))
    mantle(f, dye("cloak", (0.025, 0.1, 0.105), trim=GOLD), robe[:1], seed=9)
    idris_head(f, r, robe[:1])
    return f, dict(wall=(0.07, 0.115, 0.12))


def jalal_head(f, r, layers):
    """Gold silk, and pearls."""
    turban(f, dye("sash", (0.5, 0.27, 0.05)), wraps=10, fat=0.031, size=0.8, jewel=(r["ruby"], r["gold"]))
    strung(f, layers[:1], r["pearl"], 0.1, 0.0052, 41, (r["ruby"], r["gold"]))


def merchant(w, r):
    """Jalal al-Tajir, who can afford it."""
    f = base(WHO["merchant"][0], **WHO["merchant"][1])
    robe = f.wear(tunic(f, dye("robe", (0.13, 0.03, 0.17), trim=GOLD), hem=f.crotch, seed=12, trim=0.05))
    mantle(f, dye("cloak", (0.06, 0.016, 0.085), trim=GOLD), robe[:1], seed=7, open_=32)
    jalal_head(f, r, robe[:1])
    return f, dict(wall=(0.14, 0.075, 0.15))


def nahar_head(f, r, layers):
    """Black from the throat up, under a golden scorpion."""
    black = dye("black", (0.018, 0.017, 0.019))
    cloth = muffler(f, black)
    headcloth(f, black, dye("cord", (0.006, 0.006, 0.007)), layers=[*layers, cloth[1]], seed=8, open_=44, sides=0.5, back=0.6)
    c, _, ry, top = skull(f)
    at = np.array([0, c[1] - ry - 0.035, top - 0.05])
    shape = lambda points: [at + np.array([x, 0.0, z]) * 0.0015 for x, z in points]
    for points, radii in (([(0, 17), (7, 15), (10, 9), (6, 4), (0, 1), (0, -6), (0, -12)], (0.4, 1.1, 1.5, 1.8, 2.3, 3.4, 2.2)), ([(-2, -9), (-9, -10), (-11, -16), (-6, -20)], (1, 1.1, 1.9, 0.5)), ([(2, -9), (9, -10), (11, -16), (6, -20)], (1, 1.1, 1.9, 0.5))):
        rigid(finish(gear.sweep("sign", shape(points), [v * 0.0013 for v in radii], 10), r["gold"], 0), f, "head")


def scorpion(w, r):
    """Nahar, the Scorpion, whose face nobody has seen."""
    f = base(WHO["scorpion"][0], **WHO["scorpion"][1])
    robe = f.wear(tunic(f, dye("robe", (0.03, 0.026, 0.026), trim=(0.2, 0.12, 0.04)), hem=f.crotch, seed=38, trim=0.03))
    nahar_head(f, r, robe[:1])
    return f, dict(wall=(0.13, 0.085, 0.06))


def aldric_head(f, w, r, coat):
    """A helmet that is a crown."""
    hood = coif(f, w.mail, layers=coat[:1])
    helmet(f, w.steel, r["gold"], tall=0.0, nasal=True, spike=False)
    c, rx, ry, _ = skull(f)
    circlet(f, r["gold"], c[2] + 0.03, lambda a: 0.026 + 0.034 * max(0.0, math.cos(a * 4)) ** 3, out=0.024)
    for k in range(8):
        a = k * math.pi / 4
        rigid(ball((math.sin(a) * (rx + 0.0255), c[1] - math.cos(a) * (ry + 0.0255), c[2] + 0.05), 0.005, r["pearl"] if k % 2 else r["ruby"], 14), f, "head")
    return hood


def iron_regent(w, r):
    """Aldric of Kaldmark, from the north."""
    f = base(WHO["iron_regent"][0], **WHO["iron_regent"][1])
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch, name="hauberk", flare=0.1, pleats=5, loose=0.5, trim=0))
    coat = f.wear(tunic(f, dye("surcoat", (0.035, 0.05, 0.075), trim=GOLD), hem=f.crotch, sleeve=0.14, name="surcoat", seed=8, over=hauberk[:1], trim=0.04, neck=0.035))
    hood = aldric_head(f, w, r, coat)
    cloak = mantle(f, dye("cloak", (0.06, 0.068, 0.08), coarse=1.8), [coat[0], hood[1]])
    fur(f, [coat[0], hood[1], cloak[0]], (0.07, 0.055, 0.042))
    return f, dict(wall=(0.08, 0.095, 0.115))


def tamira_head(f, r, layers):
    """A veil under a crown with three peaks."""
    headcloth(f, dye("veil", (0.5, 0.2, 0.05), trim=GOLD), r["gold"], layers=layers, seed=5, open_=62, sides=0.5, back=0.55, fillet=True)
    def peaks(a):
        return 0.013 + 0.045 * math.exp(-(a / 0.13) ** 2) + 0.022 * sum(math.exp(-((abs(a) - b) / 0.1) ** 2) for b in (0.42, 0.78))
    _, front = circlet(f, r["gold"], f.top - 0.074, peaks, out=0.0275)
    for part in gem(front + [0, 0, 0.018], r["turquoise"], r["gold"], 1.0):
        rigid(part, f, "head")
    strung(f, layers[:1], r["gold"], 0.085, 0.0042, 47, (r["turquoise"], r["gold"]))


def sand_queen(w, r):
    """Queen Tamira of the Sands."""
    f = base(WHO["sand_queen"][0], **WHO["sand_queen"][1])
    robe = f.wear(tunic(f, dye("robe", (0.3, 0.085, 0.02), trim=GOLD), hem=f.crotch, seed=21, trim=0.05, neck=0.012))
    tamira_head(f, r, robe[:1])
    return f, dict(wall=(0.3, 0.15, 0.06))


def raiders(w, r):
    """Whoever leads them this time."""
    f = base("raider", age=0.58, face="falcon", mood="grim", brow=5, skin=("middleage", 0.66), muscle=0.7, weight=0.36, height=0.6, african=0.2, hair=0)
    robe = f.wear(tunic(f, dye("robe", (0.05, 0.036, 0.026), dust=0.5), hem=f.crotch, seed=40, trim=0.0))
    rust = dye("rust", (0.17, 0.035, 0.018), dust=0.45)
    cloth = muffler(f, rust, seed=5)
    mantle(f, dye("cloak", (0.035, 0.028, 0.024), dust=0.5, coarse=1.6), [robe[0], cloth[1]], seed=11, trim=0.0)
    turban(f, rust, wraps=8, fat=0.029, size=0.86)
    gear.baldric(f, w.leather, side=1)
    return f, dict(wall=(0.1, 0.115, 0.11))


RULERS = ["player", "falcon", "architect", "merchant", "scorpion", "iron_regent", "sand_queen", "raiders"]


def portrait(out, name, samples):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    frame, how = globals()[name](Wardrobe(), riches())
    faces.groom(frame.body)
    rig = frame.rig
    pose.strike(rig, EMPTY)
    # The shoulders are turned away and the face is turned back.
    pose.turn(rig, "neck_01", (0, 0, 1), how.get("look", -7))
    pose.turn(rig, "head", (0, 0, 1), how.get("look", -7))
    pose.turn(rig, "head", (1, 0, 0), how.get("nod", -4))
    frame.body.modifiers.new("skin only", "MASK").vertex_group = "body"
    look.studio(tuple(round(s * LARGE) for s in SIZE), samples, how["wall"])
    # From beside the camera, or turbans and helmets would leave the eyes in the dark.
    for lamp, where, energy, size in (("eyes", (-0.25, -2.6, 1.75), 16, 0.5), ("wall", (1.5, 4.5, 3.2), 420, 2.5)):
        light = bpy.data.objects.new(lamp, bpy.data.lights.new(lamp, "AREA"))
        light.data.energy, light.data.size, light.location = energy, size, where
        light.rotation_euler = (Vector((0.3, 10, 1.6) if lamp == "wall" else (0, 0, 1.68)) - light.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(light)
    head = rig.matrix_world @ rig.pose.bones["head"].head
    large = out / f"{name}.png"
    look.shoot(large, head + Vector((0.012, 0, 0.004)), 1.5, turn=how.get("turn", -24), pitch=3, lens=85)
    Image.open(large).convert("RGB").resize(SIZE, Image.LANCZOS).save(out / f"{name}.webp", quality=86, method=6)
    large.unlink()


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*")
    options.add_argument("--samples", type=int, default=24)
    args = options.parse_args()
    for ruler in args.names or RULERS:
        portrait(args.out, ruler, args.samples)
