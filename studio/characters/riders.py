"""Everybody who fights from the saddle: the rider from roster.py's wardrobe, and the mount beneath."""
import math

import numpy as np
from mathutils import Matrix

import animal
import beasts
import birds
import gear
import motion
import pose
import tack
from cloth import belt, boots, gloves, trousers, tunic, under
from face import groom
from headgear import coif, headcloth, helmet, mask, turban, veil
from roster import EMPTY, UP, Wardrobe, base, cape, give, painted
from seat import Seat

SEAT = {"thigh_l": (0.66, -0.66, -0.5), "calf_l": (-0.1, 0.3, -1), "foot_l": (0.16, -1, -0.1), "thigh_r": (-0.66, -0.66, -0.5), "calf_r": (0.1, 0.3, -1), "foot_r": (-0.16, -1, -0.1)}
REIN = {"upperarm_l": (0.22, -0.12, -1), "lowerarm_l": (-0.22, -0.95, 0.02), "hand_l": (-0.3, -0.95, -0.05)}
LANCE = {"upperarm_r": (-0.34, -0.02, -1), "lowerarm_r": (-0.12, -0.9, 0.12), "hand_r": (0.0, -1, 0.1)}
SADDLE = 0.03
SWORD = {"upperarm_r": (-0.4, -0.1, -1), "lowerarm_r": (-0.25, -0.75, 0.65), "hand_r": (0.1, -0.75, 0.6)}


class Steed:
    def __init__(self, color, kind="horse", cloth="team", breast=True, rear=True, tassels="team_plain", blaze=0.5, seed=1, armor=None, load=False):
        self.__dict__.update(locals())


def mounted(w, steed, name, **who):
    """A body with its saddled animal, before it is dressed: what it wears has to fall over the saddle."""
    f = base(name, **who)
    rig, parts, flesh = beast(steed)
    f.steed, f.mount = steed, tack.Mount(rig, parts[0], flesh, under([parts[0]]))
    lift = f.mount.top(SADDLE) + 0.075 - (f.crotch - 0.02)
    f.place = Matrix.Translation((0, -SADDLE - f.bone("thigh_l")[1], lift))
    cloth, plated = getattr(w, steed.cloth), steed.armor in ("cloth", "plates")
    if steed.armor == "cloth":
        # A long cloth over chest and quarters, shorter where the spurs go.
        tack.saddlecloth(f.mount, cloth, 0.62, -0.79, 0.72, gap=0.02, trim=0.07, edge=w.brass_cord, name="trapper", hem=lambda y: 0.74 + 0.3 * math.exp(-((y - 0.02) / 0.2) ** 2), folds_=0.035)
    elif steed.armor == "plates":
        tack.barding(f.mount, w.blue_steel, w.team_cord, 0.64, -0.8, lambda y: 0.86 + 0.1 * math.cos(y * 4), gape=(-0.34, 0.27))
        tack.chamfron(f.mount, w.blue_steel, w.brass)
    elif steed.armor == "royal":
        tack.chamfron(f.mount, w.brass, w.blue_steel)
    if steed.kind == "horse":
        under_it = tack.saddlecloth(f.mount, cloth, edge=w.brass_cord, gap=0.03 if plated else 0.012)
    else:
        under_it = tack.saddlecloth(f.mount, cloth, 0.34, -0.5, 1.28, edge=w.brass_cord, trim=0.08, gap=0.02, folds_=0.012)
    f.seat = Seat(f, {**EMPTY, **SEAT}, f.place, [f.mount.body, under_it[0], *tack.saddle(f.mount, w.leather, w.brass, SADDLE, 0.045 if plated else 0.03)])
    return f


def scout(w):
    f = mounted(w, Steed("chestnut", cloth="sand"), "scout", age=0.5, face="lean", mood="squint", brow=9, skin=("young", 0.45), muscle=0.5, weight=0.34, hair=0.008)
    f.wear(trousers(f, w.sand, seed=41))
    boots(f, w.boot, 0.26, straps=w.leather)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.12, sleeve=0.9, seed=42, trim=0.035, slit=True, flare=0.2))
    belt(f, w.linen, wide=0.08, wound=2, tail=0.3)
    gear.baldric(f, w.leather, side=1)
    headcloth(f, w.linen, w.cord, layers=robe[:1], seed=9)
    gear.hang(gear.scabbard(w.dark, w.brass, 0.72, 0.2, 0.044, w.leather), f, (0.2, 0.02, f.hip + 0.06), turn=(40, 0, 0))
    gear.hold(gear.spear(w.wood, w.steel, long=2.2, head=0.2, below=0.75), f, "r")
    return f, {**EMPTY, **SEAT, **REIN, **LANCE}, {"r": (-0.1, -0.12, 1), "l": UP}, "lr"


def light_cavalry(w):
    f = mounted(w, Steed("bay", seed=2), "light_cavalry", age=0.58, face="falcon", mood="stern", brow=5, skin=("middleage", 0.35), muscle=0.65, weight=0.38, hair=0.016)
    f.wear(trousers(f, w.wool, seed=43))
    boots(f, w.boot, 0.28)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.06, sleeve=0.9, seed=44, trim=0.04, slit=True, flare=0.2))
    f.wear(gear.lamellar(f, w.steel, w.leather, low=f.hip + 0.05, out=0.006)[:1])
    belt(f, w.leather, buckle=w.brass)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.steel, w.brass, tall=0.08)
    gear.hold(gear.sword(w.steel, w.dark, w.brass, long=0.84, curve=0.2, wide=0.046, edge=w.blade), f, "r", turn=180)
    gear.strap(gear.shield("round", painted(0.3), w.wood, w.brass, w.brass, 0.3), f)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def heavy_cavalry(w):
    f = mounted(w, Steed("black", armor="plates", rear=False, breast=False, seed=3, blaze=0), "heavy_cavalry", age=0.62, face="broad", mood="grim", brow=5, skin=("middleage", 0.3), muscle=0.85, weight=0.45, height=0.64, hair=0.02)
    f.wear(trousers(f, w.charcoal, seed=45, greaves=True))
    boots(f, w.boot, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.08, sleeve=0.9, bell=-0.005, flare=0.2, pleats=6, name="hauberk", loose=0.5, trim=0, slit=True))
    f.wear(gear.lamellar(f, w.blue_steel, w.team_cord, low=f.hip + 0.03, out=0.008, wide=0.034, tall=0.06)[:1])
    belt(f, w.dark, buckle=w.brass, wide=0.055)
    gloves(f, w.dark)
    for s in "lr":
        gear.lames(f, w.blue_steel, s, count=5, trim=w.brass, size=0.1)
        gear.plates_on(f, w.blue_steel, "lowerarm", "hand", s, (0.2, 0.92), 0.022, name="bracer", trim=w.brass)
        gear.plates_on(f, w.blue_steel, "calf", "foot", s, (0.1, 0.86), 0.005, cover=220, trim=w.brass)
    coif(f, w.mail, layers=hauberk[:1])
    helmet(f, w.blue_steel, w.brass, tall=0.1, nasal=False, plume=w.team_plain)
    mask(f, w.steel, w.brass)
    gear.hold(gear.mace(w.steel), f, "r")
    gear.strap(gear.shield("round", painted(0.33), w.wood, w.blue_steel, w.brass, 0.33), f)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def desert_rider(w):
    f = mounted(w, Steed("dun", "camel", seed=4), "desert_rider", age=0.55, face="lean", mood="wary", brow=5, skin=("middleage", 0.6), muscle=0.55, weight=0.34, african=0.3, hair=0.012)
    f.wear(trousers(f, w.linen, seed=46))
    boots(f, w.leather, 0.14, straps=w.dark)
    robe = f.wear(tunic(f, w.linen, hem=f.knee - 0.04, sleeve=0.92, seed=47, trim=0.035, flare=0.2))
    belt(f, w.team_plain, wide=0.09, wound=3, tail=0.3)
    gear.baldric(f, w.leather, side=1)
    cape(f, w.team, robe[:1], long=0.95, trim=0.05, seed=5)
    veil(f, w.team_plain)
    turban(f, w.team_plain, wraps=8, fat=0.029)
    gear.hold(gear.sword(w.steel, w.dark, w.brass, long=0.84, curve=0.26, wide=0.046, edge=w.blade), f, "r", turn=180)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def lancer(w):
    f = mounted(w, Steed("grey", armor="cloth", rear=False, breast=False, seed=5, blaze=0), "lancer", age=0.6, face="falcon", mood="stern", brow=9, skin=("middleage", 0.35), muscle=0.75, weight=0.4, height=0.62, hair=0.02)
    f.wear(trousers(f, w.linen, seed=48))
    boots(f, w.boot, 0.28)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.04, sleeve=0.9, bell=-0.005, seed=49, trim=0.045, slit=True, flare=0.2))
    plate = f.wear(gear.cuirass(f, w.steel, out=0.02, layers=robe[:1], trim=w.brass))
    gear.mirror(f, w.steel, w.brass, plate[:1])
    gloves(f, w.leather)
    belt(f, w.linen, wide=0.09, wound=2, tail=0.3)
    for s in "lr":
        gear.lames(f, w.steel, s, count=4, trim=w.brass)
        gear.plates_on(f, w.steel, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.brass)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.steel, w.brass, tall=0.1, plume=w.linen)
    gear.hold(gear.spear(w.wood, w.steel, long=3.3, head=0.28, below=1.05) + gear.pennon(w.flag, 2.0), f, "r")
    gear.strap(gear.shield("kite", painted(0.34, kite=True), w.wood, w.steel, w.brass, 0.34), f)
    return f, {**EMPTY, **SEAT, **REIN, **LANCE}, {"r": (-0.06, -0.1, 1), "l": UP}, "lr"


def mounted_archer(w):
    f = mounted(w, Steed("dun", cloth="indigo", seed=6), "mounted_archer", age=0.52, face="round", mood="squint", brow=9, skin=("young", 0.3), muscle=0.55, weight=0.38, asian=0.6, african=0.0, hair=0.01)
    f.wear(trousers(f, w.charcoal, seed=50))
    boots(f, w.boot, 0.28)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.06, sleeve=0.9, bell=-0.005, seed=51, trim=0.04, slit=True, flare=0.2))
    f.wear(gear.cuirass(f, w.leather, out=0.014, layers=robe[:1], trim=w.dark, name="jerkin", ridge=0))
    belt(f, w.leather, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.dark)
    helmet(f, w.steel, w.brass, tall=0.06, nasal=False, curtain=w.mail, layers=robe[:1])
    gear.hang(gear.quiver(w.dark, w.pale, w.steel, w.feather, count=13), f, (-0.27, 0.05, f.hip - 0.22), turn=(-25, 12, 0))
    gear.hold(gear.bow(w.wood, w.cord, long=1.15, grip=w.leather), f, "l", turn=180)
    give(f, gear.carried(gear.arrow(w.pale, w.steel, w.feather, 0.84)))
    return f, {**EMPTY, **SEAT, "upperarm_l": (0.4, -0.45, -1), "lowerarm_l": (0.05, -1, 0.12), "hand_l": (0, -1, 0.1), "upperarm_r": (-0.25, -0.1, -1), "lowerarm_r": (0.3, -0.95, 0.0), "hand_r": (0.35, -0.95, 0.0)}, {"l": (0.2, -0.1, 1)}, "lr"


def mounted_commander(w):
    f = mounted(w, Steed("white", armor="royal", seed=7, blaze=0), "mounted_commander", age=0.72, face="falcon", mood="stern", brow=5, skin=("middleage", 0.35), muscle=0.75, weight=0.42, height=0.62, hair=0.04, grey=0.25)
    f.wear(trousers(f, w.linen, seed=52))
    boots(f, w.boot, 0.28)
    robe = f.wear(tunic(f, w.team, hem=f.knee - 0.02, sleeve=0.92, bell=-0.005, seed=53, trim=0.05, slit=True, pleats=11, flare=0.22))
    plate = f.wear(gear.cuirass(f, w.brass, out=0.022, layers=robe[:1], trim=w.blue_steel))
    belt(f, w.linen, wide=0.1, wound=3, tail=0.35)
    for s in "lr":
        gear.lames(f, w.brass, s, count=4, trim=w.blue_steel)
        gear.plates_on(f, w.brass, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.blue_steel)
    cape(f, w.charcoal, [robe[0], plate[0]], long=1.05)
    turban(f, w.linen, wraps=10, fat=0.031, jewel=(w.ruby, w.brass), feather=w.feather)
    gear.hold(gear.sword(w.steel, w.dark, w.brass, long=0.86, curve=0.24, wide=0.048, edge=w.blade), f, "r", turn=180)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def caravan(w):
    f = mounted(w, Steed("dun", "camel", seed=6, load=True), "caravan", age=0.75, face="lean", mood="calm", brow=5, skin=("middleage", 0.5), muscle=0.35, weight=0.55, hair=0.045, grey=0.35)
    f.wear(trousers(f, w.linen, seed=61))
    boots(f, w.leather, 0.1, straps=w.dark)
    shirt = f.wear(tunic(f, w.linen, sleeve=0.95, seed=62, trim=0.035))
    f.wear(tunic(f, w.indigo, hem=f.knee - 0.1, sleeve=0.62, seed=63, trim=0.05, neck=0.035, over=shirt[:1], name="coat", band=False))
    belt(f, w.team_plain, wide=0.1, wound=3, tail=0.3)
    gear.hang(gear.bag(w.leather, w.brass), f, (-0.24, -0.03, f.hip + 0.08), turn=(0, 0, -75))
    turban(f, w.sand, wraps=9, fat=0.03)
    return f, {**EMPTY, **SEAT, **REIN}, {"l": UP}, "l"


RIDERS = ["caravan", "scout", "light_cavalry", "heavy_cavalry", "desert_rider", "lancer", "mounted_archer", "mounted_commander"]
# Without a rider, as they stand in the stables, the pens and the wild.
ALONE = {"horse": Steed("bay", seed=7), "camel": Steed("dun", "camel", seed=8), "goat": Steed("dark", "goat", seed=9), "gazelle": Steed("fawn", "gazelle", seed=10),
         "lion": Steed("male", "lion", seed=11), "lion_b": Steed("female", "lion", seed=12), "dog": Steed("hound", "dog", seed=13), "dog_b": Steed("street", "dog", seed=14),
         "cow": Steed("brown", "cow", seed=15), "cow_b": Steed("pale", "cow", seed=16), "sheep": Steed("white", "sheep", seed=17), "donkey": Steed("grey", "donkey", seed=18),
         "hen": Steed("hen", "bird", seed=19), "rooster": Steed("cock", "bird", seed=20), "dove": Steed("dove", "bird", seed=21), "crow": Steed("crow", "bird", seed=22)}


def beast(steed):
    """The animal of a steed: (rig, parts, flesh)."""
    return getattr(next(m for m in (animal, beasts, birds) if hasattr(m, steed.kind)), steed.kind)(steed.color, seed=steed.seed, blaze=steed.blaze)


def build(name):
    """Returns (frame, skeleton, grips, mount, place): `place` puts the rider's rig on the mount at rest."""
    w = Wardrobe()
    frame, directions, ups, fists = globals()[name](w)
    groom(frame.body)
    skeleton, mount, steed, place = motion.Skeleton(frame.rig), frame.mount, frame.steed, frame.place
    pose.strike(frame.rig, directions, ups=ups, fists=fists)
    grips = {"seat": motion.snapshot(frame.rig, skeleton)}
    bones = frame.rig.pose.bones
    there = lambda p: animal.out(np.array(place @ (frame.rig.matrix_world @ p)))
    hand, tassel = there(bones["hand_l"].tail), getattr(w, steed.tassels)
    if steed.kind == "camel":
        tack.camel_tack(mount, w.leather, tassel, w.brass_cord, hand)
        if steed.load:
            tack.load(mount, w.sand, w.rust, w.brass_cord, w.leather)
    else:
        tack.bridle(mount, w.leather, w.brass, tassel, w.brass_cord, hand)
        tack.harness(mount, w.leather, tassel, w.brass_cord, steed.breast, steed.rear, w.brass)
        for s in "lr":
            foot = (there(bones[f"ball_{s}"].head) + there(bones[f"foot_{s}"].head)) / 2
            ball = there(bones[f"ball_{s}"].head)
            tack.stirrup(mount, w.leather, w.steel, (foot[0], ball[1] - 0.02, ball[2] - 0.035), s, SADDLE + 0.07)
    frame.rig.matrix_world = place
    return frame, skeleton, grips, mount, place
