"""The people who live in a castle without serving in it: children, women, old men, a merchant and those who entertain the rest."""
import math

import bpy

import fabric
import gear
from cloth import belt, boots, finish, new_object, rigid, trousers, tunic
from headgear import headcloth, lathe, skull, turban
from roster import EMPTY, LINEN, LOWERED, ON_HIP, UP, base

FRAME_DRUM = {"upperarm_l": (0.3, -0.35, -1), "lowerarm_l": (-0.25, -0.75, 0.75), "hand_l": (-0.15, -0.35, 1), "upperarm_r": (-0.4, -0.15, -1), "lowerarm_r": (0.45, -0.9, 0.45), "hand_r": (0.7, -0.6, 0.35)}
STAFF = {"upperarm_r": (-0.3, -0.05, -1), "lowerarm_r": (-0.1, -0.95, 0.15), "hand_r": (0.0, -1, 0.05)}


def dyed(name, color, **more):
    return fabric.cloth(name, color, dust=more.pop("dust", 0.35), **more)


def turned(name, profile, at, material, around=40):
    """A pot, basket or drum: (radius, height) points turned around an upright axis."""
    verts, faces = lathe([(r, at[2] + z) for r, z in profile], at, 1, 1, around)
    return finish(new_object(name, verts, faces), material, 0.006)


def on_head(frame, parts):
    """Carried on the head. It hangs on the left hand's own bone, which is only there while it is carried."""
    for part in parts:
        part["gear"], part.hide_render = "tool", True
        rigid(part, frame, "hand_l")


def jar(frame, clay, cloth_):
    """A water jar on a ring of cloth."""
    c, _, _, top = skull(frame)
    at = (c[0], c[1], top + 0.02)
    ring = turned("ring", [(0.03, 0.0), (0.075, -0.005), (0.09, 0.015), (0.07, 0.035), (0.03, 0.03)], at, cloth_)
    pot = turned("jar", [(0.03, 0.03), (0.075, 0.04), (0.125, 0.11), (0.15, 0.2), (0.14, 0.28), (0.09, 0.35), (0.055, 0.385), (0.055, 0.42), (0.078, 0.44), (0.07, 0.446), (0.045, 0.42), (0.04, 0.38)], at, clay)
    on_head(frame, [ring, pot])


def basket(frame, straw, fill, cloth_):
    """A flat basket of bread or fruit."""
    c, _, _, top = skull(frame)
    at = (c[0], c[1], top + 0.02)
    ring = turned("ring", [(0.03, 0.0), (0.075, -0.005), (0.09, 0.015), (0.07, 0.035), (0.03, 0.03)], at, cloth_)
    tray = turned("basket", [(0.02, 0.03), (0.15, 0.035), (0.21, 0.08), (0.235, 0.14), (0.225, 0.145), (0.2, 0.09)], at, straw)
    heap = []
    for i in range(14):
        a, r = i * 2.4, 0.055 * math.sqrt(i)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=0.055, location=(at[0] + math.cos(a) * r, at[1] + math.sin(a) * r, at[2] + 0.135 + 0.05 * (1 - r / 0.21)), scale=(1, 1, 0.7))
        bpy.ops.object.transform_apply()
        heap.append(finish(bpy.context.object, fill, 0))
    on_head(frame, [ring, tray, *heap])


def drum(wood_, skin_, brass_):
    """A frame drum, held by its rim: the fist is at the origin, the skin faces ahead (-Y)."""
    parts, r = [], 0.21
    for name, profile, material in (("rim", [(r, -0.03), (r + 0.012, -0.03), (r + 0.012, 0.035), (r, 0.035)], wood_), ("skin", [(0.0, 0.032), (r, 0.032)], skin_)):
        verts, faces = lathe(profile, (0, 0, 0), 1, 1, 28)
        ob = finish(new_object(name, [(x, -z, y + r) for x, y, z in verts], faces), material, 0)
        parts.append(ob)
    for k in range(6):
        a = k * math.pi / 3 + 0.5
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.018, location=(math.cos(a) * (r + 0.016), 0, r + math.sin(a) * (r + 0.016)))
        bpy.ops.object.transform_apply()
        parts.append(finish(bpy.context.object, brass_, 0))
    return parts


def child(w):
    f = base("child", hair=0, age=0.17, face="round", mood="calm", brow=5, skin=("young", 0.45), muscle=0.45, weight=0.45, height=0.5)
    f.wear(trousers(f, w.sand, seed=61))
    boots(f, w.leather, 0.07, straps=w.dark)
    f.wear(tunic(f, dyed("saffron", (0.36, 0.19, 0.045)), hem=f.knee + 0.02, sleeve=0.8, seed=60, trim=0.0, band=False, loose=1.1))
    belt(f, w.team_plain, wide=0.06, wound=2, tail=0.18)
    turban(f, w.linen, wraps=6, fat=0.017, tail=False, size=0.72, rise=0.024)
    return f, {**EMPTY}, {}, ""


def child_b(w):
    f = base("child_b", hair=0, male=0.0, age=0.16, face="soft", mood="calm", brow=8, skin=("young", 0.3), muscle=0.4, weight=0.45, height=0.45)
    f.wear(trousers(f, w.linen, seed=63))
    boots(f, w.leather, 0.07, straps=w.dark)
    dress = f.wear(tunic(f, dyed("rose", (0.3, 0.07, 0.05), trim=LINEN), hem=f.ankle + 0.12, sleeve=0.9, seed=62, trim=0.03, pleats=10, flare=0.1))
    belt(f, w.team_plain, wide=0.05, wound=1, tail=0.16)
    headcloth(f, w.linen, w.rust, layers=dress[:1], seed=21, open_=56, sides=0.3, back=0.4, fillet=True)
    return f, {**EMPTY}, {}, ""


def woman(w):
    f = base("woman", hair=0, male=0.0, age=0.55, face="soft", mood="calm", brow=8, skin=("young", 0.4), muscle=0.45, weight=0.48, height=0.5)
    f.wear(trousers(f, w.linen, seed=65))
    boots(f, w.leather, 0.1, straps=w.dark)
    dress = f.wear(tunic(f, dyed("plum", (0.11, 0.022, 0.05), trim=(0.45, 0.28, 0.1)), hem=f.ankle + 0.06, sleeve=0.95, seed=64, loose=1.15, trim=0.04, pleats=12, flare=0.14))
    belt(f, w.team_plain, wide=0.075, wound=2, tail=0.32)
    headcloth(f, dyed("cream", (0.5, 0.42, 0.3)), w.brass_cord, layers=dress[:1], seed=22, open_=50, sides=0.46, back=0.72, fillet=True)
    jar(f, fabric.plain("clay", (0.3, 0.115, 0.045), 0.8), w.linen)
    return f, {**EMPTY}, {}, ""


def woman_b(w):
    f = base("woman_b", hair=0, male=0.0, age=0.68, face="soft", mood="calm", brow=8, skin=("middleage", 0.5), muscle=0.45, weight=0.58, height=0.45, african=0.35)
    f.wear(trousers(f, w.sand, seed=67))
    boots(f, w.leather, 0.1, straps=w.dark)
    dress = f.wear(tunic(f, dyed("teal", (0.025, 0.095, 0.1), trim=LINEN), hem=f.ankle + 0.06, sleeve=0.95, seed=66, loose=1.2, trim=0.04, pleats=12, flare=0.14))
    belt(f, w.linen, wide=0.08, wound=2, tail=0.3)
    headcloth(f, dyed("ochre", (0.33, 0.16, 0.045)), w.rust, layers=dress[:1], seed=23, open_=50, sides=0.46, back=0.72, fillet=True)
    basket(f, w.straw, fabric.plain("bread", (0.36, 0.17, 0.055), 0.85), w.linen)
    return f, {**EMPTY}, {}, ""


def elder(w):
    f = base("elder", age=0.95, face="long", mood="tired", brow=5, skin=("old", 0.35), muscle=0.4, weight=0.35, height=0.5, hair=0.07, grey=0.92)
    f.wear(trousers(f, w.linen, seed=69))
    boots(f, w.leather, 0.1, straps=w.dark)
    robe = f.wear(tunic(f, w.linen, hem=f.ankle + 0.1, sleeve=0.95, seed=68, loose=1.15, trim=0.03, pleats=10))
    f.wear(tunic(f, dyed("walnut", (0.085, 0.042, 0.02), stripes=(0.3, 0.2, 0.1)), hem=f.ankle + 0.2, sleeve=0.75, seed=70, loose=1.0, trim=0.0, slit=True, name="abaya", over=robe[:1], neck=0.035))
    headcloth(f, w.linen, w.cord, layers=robe[:1], seed=24, sides=0.5, back=0.7)
    gear.hold([gear.pole("staff", -0.98, 0.55, 0.016, w.wood)], f, "r")
    return f, {**EMPTY, **STAFF}, {"r": UP}, "r"


def merchant(w):
    f = base("merchant", age=0.7, face="round", mood="calm", brow=9, skin=("middleage", 0.35), muscle=0.45, weight=0.72, height=0.5, hair=0.045, grey=0.12)
    f.wear(trousers(f, w.linen, seed=72))
    boots(f, w.boot, 0.12, straps=w.brass)
    robe = f.wear(tunic(f, dyed("striped", (0.5, 0.41, 0.28), stripes=(0.24, 0.05, 0.03)), hem=f.ankle + 0.1, sleeve=0.95, seed=71, loose=1.1, trim=0.03, pleats=10))
    belt(f, w.team_plain, wide=0.13, wound=3, tail=0.36)
    f.wear(tunic(f, w.green, hem=f.ankle + 0.16, sleeve=0.6, seed=73, loose=1.0, trim=0.05, slit=True, name="coat", over=robe[:1], neck=0.04))
    turban(f, dyed("white", (0.56, 0.5, 0.41)), wraps=10, fat=0.033, rise=0.018, jewel=(w.ruby, w.brass))
    gear.hang(gear.bag(w.leather, w.brass, (0.13, 0.07, 0.12)), f, (0.19, -0.12, f.hip + 0.03), turn=(0, 0, 40))
    return f, {**EMPTY}, {}, ""


def musician(w):
    f = base("musician", age=0.5, face="lean", mood="calm", brow=9, skin=("young", 0.5), muscle=0.5, weight=0.4, height=0.55, african=0.3, hair=0.012)
    f.wear(trousers(f, w.linen, seed=75))
    boots(f, w.boot, 0.12, straps=w.brass)
    robe = f.wear(tunic(f, dyed("saffron", (0.38, 0.2, 0.04), trim=(0.35, 0.05, 0.03)), hem=f.knee - 0.12, sleeve=0.95, seed=74, loose=1.1, trim=0.045, pleats=11))
    belt(f, w.team_plain, wide=0.1, wound=3, tail=0.4)
    f.wear(tunic(f, dyed("plum", (0.11, 0.02, 0.045), trim=(0.45, 0.28, 0.1)), hem=f.crotch - 0.06, sleeve=0.08, seed=76, loose=0.8, trim=0.04, slit=True, name="vest", over=robe[:1], neck=0.035))
    turban(f, w.rust, wraps=8, fat=0.028, feather=w.feather)
    gear.hold(drum(w.pale, fabric.plain("hide", (0.52, 0.41, 0.27), 0.7), w.brass), f, "l", turn=180)
    return f, {**EMPTY, **FRAME_DRUM}, {"l": UP}, "l"


def juggler(w):
    f = base("juggler", age=0.45, face="falcon", mood="calm", brow=9, skin=("young", 0.45), muscle=0.6, weight=0.35, height=0.5, hair=0.006)
    f.wear(trousers(f, dyed("pied", (0.34, 0.17, 0.035), stripes=(0.3, 0.035, 0.025)), seed=78, ease=0.045))
    boots(f, w.leather, 0.12, straps=w.brass)
    shirt = f.wear(tunic(f, dyed("motley", (0.03, 0.1, 0.12), stripes=(0.4, 0.24, 0.05)), hem=f.crotch - 0.12, sleeve=0.9, seed=77, loose=0.9, trim=0.0, pleats=8))
    belt(f, w.team_plain, wide=0.1, wound=3, tail=0.42)
    headcloth(f, w.rust, w.brass_cord, layers=shirt[:1], seed=25, sides=0.24, back=0.34)
    return f, {**EMPTY}, {}, ""


FOLK = ["child", "child_b", "woman", "woman_b", "elder", "merchant", "musician", "juggler"]
# How they stand about, as roster.STANDING.
STANDING = {
    "child": ("82_08", 100, dict(l=(-0.03, 0.03, 10), hips=(0.02, 0.0), look=12)),
    "child_b": ("82_08", 200, dict(l=(-0.03, 0.0, 6), r=(-0.02, 0.0, 10), hips=(-0.02, 0.0), look=-10)),
    "woman": ("82_08", 200, dict(l=(-0.03, 0.05, 8), hips=(-0.025, 0.0), look=-14)),
    "elder": ("137_41", 30, dict(l=(0.0, 0.03, 10), r=(0.0, 0.0, 14))),
    "merchant": ("82_08", 60, dict(l=(0.02, 0.1, 24), hips=(-0.04, 0.0), face=6, look=-8)),
    "musician": ("82_08", 60, dict(l=(0.02, 0.1, 14), r=(0.02, 0.0, 16), hips=(0.02, 0.0))),
    "juggler": ("137_41", 30, dict(l=(0.04, 0.02, 10), r=(0.04, 0.0, 10))),
}
