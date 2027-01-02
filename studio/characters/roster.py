"""Every character of the game: who they are, what they wear and carry, and how they hold it."""
import math

import numpy as np

import fabric
import gear
import motion
import pose
from cloth import Frame, belt, boots, drape, gloves, skirt, smoothstep, trousers, tunic
from face import groom
from headgear import brimmed, coif, headcloth, helmet, mask, turban, veil
from people import person

CRIMSON, GOLD = (0.13, 0.014, 0.011), (0.42, 0.26, 0.085)
LINEN, SAND, UMBER, INDIGO, OLIVE, CHARCOAL = (0.46, 0.39, 0.29), (0.27, 0.18, 0.1), (0.07, 0.042, 0.024), (0.03, 0.05, 0.11), (0.085, 0.085, 0.04), (0.022, 0.02, 0.019)


class Wardrobe:
    def __init__(self, team=CRIMSON):
        cloth, leather = fabric.cloth, fabric.leather
        self.team = cloth("team", team, trim=GOLD, dust=0.3)
        self.team_plain = cloth("team_plain", team, dust=0.3)
        self.linen = cloth("linen", LINEN, trim=(0.12, 0.03, 0.02), dust=0.35)
        self.sand = cloth("sand", SAND, dust=0.4)
        self.wool = cloth("wool", UMBER, dust=0.3, coarse=1.6)
        self.indigo = cloth("indigo", INDIGO, trim=LINEN, dust=0.35)
        self.olive = cloth("olive", OLIVE, dust=0.4, coarse=1.6)
        self.charcoal = cloth("charcoal", CHARCOAL, dust=0.3)
        self.leather, self.boot, self.dark = leather("leather", (0.065, 0.03, 0.014), dust=0.15), leather("boot", (0.03, 0.016, 0.009), dust=0.13), leather("dark", (0.022, 0.014, 0.01), dust=0.1)
        self.steel, self.brass, self.mail = fabric.steel(), fabric.brass(), fabric.mail()
        self.blue_steel = fabric.steel("blue_steel", (0.2, 0.215, 0.24), 0.3, 0.2)
        self.wood, self.pale = fabric.wood(), fabric.wood("pale", (0.3, 0.18, 0.085))
        self.cord, self.feather = fabric.plain("cord", (0.015, 0.012, 0.01), 0.8), fabric.plain("feather", (0.45, 0.4, 0.33), 0.8)
        self.ruby = fabric.plain("ruby", (0.13, 0.003, 0.008), 0.07)
        self.blade = fabric.steel("blade", (0.66, 0.66, 0.67), 0.2, 0.1, 0.06)
        self.olive_trim, self.sand_trim = cloth("olive_trim", (0.13, 0.15, 0.07), trim=LINEN, dust=0.35), cloth("sand_trim", SAND, trim=(0.12, 0.03, 0.02), dust=0.45)
        self.rust, self.green = cloth("rust", (0.2, 0.06, 0.02), dust=0.3), cloth("green", (0.03, 0.1, 0.05), trim=GOLD, dust=0.3)
        self.flag = fabric.cloth("flag", team, trim=GOLD, dust=0.1)
        self.brass_cord, self.team_cord = fabric.plain("brass_cord", (0.3, 0.17, 0.05), 0.5), fabric.plain("team_cord", tuple(c * 1.3 for c in team), 0.8)
        self.ember, self.fire, self.glow = fabric.plain("ember", (0.35, 0.05, 0.02), 0.7), fabric.smoulder("fire"), fabric.glow("glow", (1.0, 0.6, 0.22), 14)
        self.straw = cloth("straw", (0.42, 0.29, 0.12), coarse=4)


# How things are carried. Directions are seen from the chest: +X is the wearer's left, -Y ahead.
EMPTY = {"upperarm_l": (0.2, 0.05, -1), "lowerarm_l": (0.05, -0.3, -1), "hand_l": (0, -0.25, -1), "upperarm_r": (-0.2, 0.05, -1), "lowerarm_r": (-0.05, -0.3, -1), "hand_r": (0, -0.25, -1)}
SPEAR = {"upperarm_r": (-0.5, 0.02, -1), "lowerarm_r": (-0.5, -0.85, 0.05), "hand_r": (-0.3, -1, 0.05)}
UPRIGHT = {"upperarm_r": (-0.3, 0.16, -1), "lowerarm_r": (0.15, -0.85, 0.35), "hand_r": (0.5, -0.8, 0.25)}
LOWERED = {"upperarm_r": (-0.36, 0.1, -1), "lowerarm_r": (-0.24, -0.3, -0.95), "hand_r": (-0.15, 0.25, -0.95)}
SHIELD = {"upperarm_l": (0.34, -0.06, -1), "lowerarm_l": (-0.5, -0.82, -0.12), "hand_l": (-0.6, -0.75, -0.05)}
BOW = {"upperarm_l": (0.34, 0.04, -1), "lowerarm_l": (0.34, -0.9, -0.28), "hand_l": (0.3, -0.95, -0.15)}
ON_HIP = {"upperarm_l": (0.62, 0.25, -1), "lowerarm_l": (-0.72, -0.45, -0.5), "hand_l": (-0.9, -0.3, -0.3)}
# Across the body, its bow up; the left hand finds the stock by itself.
CROSSBOW = {"upperarm_r": (-0.34, 0.12, -1), "lowerarm_r": (0.45, -0.85, 0.02), "hand_r": (0.62, -0.6, 0.45), "upperarm_l": (0.2, -0.3, -1), "lowerarm_l": (-0.3, -0.95, 0.3), "hand_l": (-0.5, -0.8, 0.2)}
CARRYING = {"upperarm_l": (0.34, -0.1, -1), "lowerarm_l": (0.16, -0.95, 0.02), "hand_l": (0.1, -1, 0.05), "upperarm_r": (-0.25, 0.0, -1), "lowerarm_r": (0.25, -0.65, -0.7), "hand_r": (0.3, -0.6, -0.7)}
AXE = {"upperarm_r": (-0.3, -0.05, -1), "lowerarm_r": (0.35, -0.9, 0.25), "hand_r": (0.5, -0.85, 0.15), "upperarm_l": (0.3, -0.1, -1), "lowerarm_l": (-0.45, -0.85, -0.25), "hand_l": (-0.6, -0.75, -0.2)}
LOWERED_LEFT = {"upperarm_l": (0.36, 0.1, -1), "lowerarm_l": (0.24, -0.3, -0.95), "hand_l": (0.15, 0.25, -0.95)}
UP = (0.02, 0.04, 1)


def base(name, **who):
    return Frame(*person(name, **who))


def villager(w):
    f = base("villager", age=0.72, face="lean", mood="tired", brow=5, skin=("middleage", 0.45), muscle=0.5, weight=0.36, hair=0.03, grey=0.14)
    f.wear(trousers(f, w.sand))
    boots(f, w.leather, 0.1, straps=w.dark)
    f.wear(tunic(f, w.indigo, hem=f.knee - 0.02, sleeve=0.88, loose=1.15, trim=0.035))
    belt(f, w.team_plain, wide=0.1, wound=3, tail=0.34)
    turban(f, w.linen, wraps=8, fat=0.028)
    return f, {**EMPTY}, {}, ""


def militia(w):
    f = base("militia", age=0.55, face="round", mood="wary", brow=9, skin=("young", 0.4), muscle=0.5, weight=0.36, hair=0.007)
    f.wear(trousers(f, w.sand, seed=4))
    boots(f, w.leather, 0.12, straps=w.dark)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.14, sleeve=0.6, seed=3, trim=0.035, band=False))
    belt(f, w.leather, buckle=w.brass)
    headcloth(f, w.sand, w.cord, layers=robe[:1])
    gear.hold(gear.spear(w.wood, w.steel, long=2.15, head=0.2, below=1.06), f, "r")
    return f, {**EMPTY, **SPEAR}, {"r": UP}, "r"


def spearman(w):
    f = base("spearman", age=0.62, face="falcon", mood="stern", brow=9, skin=("middleage", 0.4), muscle=0.6, weight=0.38, hair=0.016)
    f.wear(trousers(f, w.wool, seed=2))
    boots(f, w.boot, straps=w.leather)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.07, sleeve=0.88, bell=-0.005, seed=5, loose=0.9, trim=0.04))
    f.wear(gear.lamellar(f, w.steel, w.leather, low=f.hip + 0.045, out=0.006)[:1])
    belt(f, w.leather, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.3, 0.9), 0.03, name="bracer", trim=w.dark)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.steel, w.brass)
    gear.hold(gear.spear(w.wood, w.steel, below=1.06), f, "r")
    gear.strap(gear.shield("round", painted(0.38), w.wood, w.brass, w.steel, 0.38), f)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": UP, "l": UP}, "lr"


def swordsman(w):
    f = base("swordsman", age=0.6, face="broad", mood="grim", brow=5, skin=("middleage", 0.3), muscle=0.7, weight=0.4, hair=0.01)
    f.wear(trousers(f, w.wool, seed=6))
    boots(f, w.boot, straps=w.leather)
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch - 0.14, sleeve=0.93, flare=0.1, pleats=5, name="hauberk", loose=0.5, trim=0))
    coat = f.wear(tunic(f, w.team, hem=f.knee + 0.08, sleeve=0.14, slit=True, name="surcoat", loose=0.9, seed=8, over=hauberk[:1], trim=0.04, neck=0.035))
    belt(f, w.leather, buckle=w.brass)
    coif(f, w.mail, layers=coat[:1])
    helmet(f, w.steel, w.steel, tall=0.02, spike=False)
    gear.hold(gear.sword(w.steel, w.leather, w.brass, edge=w.blade), f, "r")
    gear.strap(gear.shield("kite", painted(0.4, kite=True), w.wood, w.steel, w.brass, 0.4), f)
    return f, {**EMPTY, **LOWERED, **SHIELD}, {"r": (-0.3, -0.85, -0.3), "l": UP}, "lr"


def archer(w):
    f = base("archer", age=0.5, face="lean", mood="squint", brow=9, skin=("young", 0.45), muscle=0.5, weight=0.36, hair=0.007)
    f.wear(trousers(f, w.sand, seed=7))
    boots(f, w.boot, 0.2, straps=w.leather)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.1, sleeve=0.88, bell=-0.005, seed=10, trim=0.035))
    belt(f, w.leather, buckle=w.brass)
    gear.plates_on(f, w.leather, "lowerarm", "hand", "l", (0.3, 0.9), 0.03, name="bracer", trim=w.dark)
    headcloth(f, w.linen, w.cord, layers=robe[:1], seed=4)
    gear.hang(gear.quiver(w.leather, w.pale, w.steel, w.feather), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.wood, w.cord, grip=w.leather), f, "l", turn=180)
    return f, {**EMPTY, **BOW}, {"l": (0.25, -0.2, 1)}, "l"


def royal_guard(w):
    f = base("royal_guard", age=0.62, face="falcon", mood="stern", brow=5, skin=("middleage", 0.35), muscle=0.72, weight=0.38, height=0.62, hair=0.02)
    f.wear(trousers(f, w.linen, seed=3, greaves=True))
    boots(f, w.boot, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch - 0.05, sleeve=0.6, name="hauberk", flare=0.1, pleats=5, loose=0.5, trim=0))
    robe = f.wear(tunic(f, w.team, hem=f.knee - 0.05, sleeve=0.34, slit=True, name="robe", loose=0.8, over=hauberk[:1], seed=12, trim=0.05, neck=0.035))
    f.wear(gear.lamellar(f, w.brass, w.dark, low=f.hip + 0.045, out=0.006, wide=0.027, tall=0.05)[:1])
    belt(f, w.dark, buckle=w.brass)
    gloves(f, w.dark)
    for s in "lr":
        gear.lames(f, w.steel, s, trim=w.brass, size=0.094)
        gear.plates_on(f, w.steel, "lowerarm", "hand", s, (0.15, 0.92), 0.018, name="bracer", trim=w.brass)
        gear.plates_on(f, w.steel, "calf", "foot", s, (0.28, 0.86), 0.005, cover=190, trim=w.brass)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.blue_steel, w.brass, tall=0.1, ribs=14, plume=w.team_plain)
    gear.hold(gear.sword(w.steel, w.dark, w.brass, long=0.8, curve=0.2, wide=0.046, edge=w.blade), f, "r", turn=150)
    gear.strap(gear.shield("round", painted(0.32), w.wood, w.brass, w.brass, 0.32), f)
    return f, {**EMPTY, **UPRIGHT, **SHIELD}, {"r": (-0.12, 0.16, 1), "l": UP}, "lr"


def commander(w):
    f = base("commander", age=0.7, face="falcon", mood="stern", brow=5, skin=("middleage", 0.35), muscle=0.68, weight=0.42, height=0.6, hair=0.035, grey=0.08)
    f.wear(trousers(f, w.linen, seed=5))
    boots(f, w.boot, 0.28)
    robe = f.wear(tunic(f, w.team, hem=f.knee - 0.14, sleeve=0.92, slit=True, pleats=11, seed=14, trim=0.05))
    plate = f.wear(gear.cuirass(f, w.blue_steel, out=0.03, layers=robe[:1], trim=w.brass))
    belt(f, w.linen, wide=0.11, wound=3, tail=0.4, seed=3)
    for s in "lr":
        gear.lames(f, w.blue_steel, s, count=3, trim=w.brass)
    cape(f, w.charcoal, [robe[0], plate[0]])
    turban(f, w.linen, wraps=10, fat=0.031, jewel=(w.ruby, w.brass), feather=w.feather)
    gear.hold(gear.sword(w.steel, w.dark, w.brass, long=0.82, curve=0.24, wide=0.046, edge=w.blade), f, "r", turn=180)
    return f, {**EMPTY, **LOWERED, **ON_HIP}, {"r": (-0.3, -0.85, -0.3)}, "r"


def militia_b(w):
    f = base("militia_b", age=0.68, face="long", mood="tired", brow=5, skin=("middleage", 0.5), muscle=0.45, weight=0.32, height=0.6, african=0.35, hair=0.028, grey=0.2)
    f.wear(trousers(f, w.charcoal, seed=34))
    boots(f, w.dark, 0.1, straps=w.leather)
    f.wear(tunic(f, w.team, hem=f.knee + 0.05, sleeve=0.9, seed=33, trim=0.03, band=False, loose=1.1))
    belt(f, w.linen, wide=0.09, wound=2, tail=0.3, seed=7)
    turban(f, w.linen, wraps=7, fat=0.03)
    gear.hold(gear.spear(w.wood, w.steel, long=2.15, head=0.2, below=1.06), f, "r")
    return f, {**EMPTY, **SPEAR}, {"r": UP}, "r"


def spearman_b(w):
    f = base("spearman_b", age=0.5, face="round", mood="squint", brow=5, skin=("young", 0.6), muscle=0.68, weight=0.42, height=0.52, african=0.5, hair=0.006)
    f.wear(trousers(f, w.linen, seed=36))
    boots(f, w.leather, straps=w.dark)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.07, sleeve=0.88, bell=-0.005, seed=35, loose=0.9, trim=0.04))
    f.wear(gear.lamellar(f, w.leather, w.dark, low=f.hip + 0.045, out=0.006)[:1])
    belt(f, w.dark, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.3, 0.9), 0.03, name="bracer", trim=w.dark)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.steel, w.steel, tall=0.03, nasal=False, spike=False, cheeks=True)
    gear.hold(gear.spear(w.wood, w.steel, below=1.06), f, "r")
    gear.strap(gear.shield("round", painted(0.38), w.wood, w.steel, w.steel, 0.38), f)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": UP, "l": UP}, "lr"


def swordsman_b(w):
    f = base("swordsman_b", age=0.66, face="falcon", mood="wary", brow=9, skin=("middleage", 0.5), muscle=0.62, weight=0.36, height=0.6, african=0.3, hair=0.026, grey=0.06)
    f.wear(trousers(f, w.charcoal, seed=38))
    boots(f, w.boot, 0.26, straps=w.leather)
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch - 0.14, sleeve=0.6, flare=0.1, pleats=5, name="hauberk", loose=0.5, trim=0))
    coat = f.wear(tunic(f, w.team, hem=f.knee + 0.1, sleeve=0.14, slit=True, name="surcoat", loose=0.9, seed=37, over=hauberk[:1], trim=0.04, neck=0.035))
    belt(f, w.dark, buckle=w.steel)
    for s in "lr":
        gear.plates_on(f, w.steel, "lowerarm", "hand", s, (0.2, 0.92), 0.02, name="bracer", trim=w.steel)
    coif(f, w.mail, layers=coat[:1])
    helmet(f, w.steel, w.brass, tall=0.07)
    gear.hold(gear.sword(w.steel, w.leather, w.brass, edge=w.blade), f, "r")
    gear.strap(gear.shield("kite", painted(0.4, kite=True), w.wood, w.steel, w.brass, 0.4), f)
    return f, {**EMPTY, **LOWERED, **SHIELD}, {"r": (-0.3, -0.85, -0.3), "l": UP}, "lr"


def shieldman_b(w):
    f = base("shieldman_b", age=0.52, face="lean", mood="stern", brow=9, skin=("young", 0.45), muscle=0.78, weight=0.42, height=0.64, african=0.3, hair=0.012)
    f.wear(trousers(f, w.linen, seed=40, greaves=True))
    boots(f, w.leather, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.14, sleeve=0.93, flare=0.1, pleats=6, name="hauberk", loose=0.5, trim=0))
    belt(f, w.team_plain, wide=0.08, wound=2, tail=0.26, seed=11)
    gear.baldric(f, w.dark, side=-1)
    gloves(f, w.leather)
    for s in "lr":
        gear.lames(f, w.steel, s, count=3, trim=w.brass, size=0.092)
        gear.plates_on(f, w.steel, "calf", "foot", s, (0.28, 0.86), 0.005, cover=190, trim=w.brass)
    coif(f, w.mail, layers=hauberk[:1])
    brimmed(f, w.steel, trim=w.brass)
    gear.hang(gear.scabbard(w.dark, w.brass, 0.62, 0, 0.05, w.leather), f, (0.2, -0.02, f.hip + 0.05), turn=(18, 0, 0))
    gear.hold(gear.spear(w.wood, w.steel, long=1.9, below=1.06), f, "r")
    gear.strap(gear.shield("tower", fabric.painted("tower", CRIMSON, GOLD, 0.46, (0, 0.3, 0.3)), w.wood, w.brass, w.steel, 0.46), f, out=0.085, drop=-0.02)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": UP, "l": UP}, "lr"


def archer_b(w):
    f = base("archer_b", age=0.64, face="falcon", mood="calm", brow=5, skin=("middleage", 0.5), muscle=0.55, weight=0.34, height=0.58, african=0.3, hair=0.03, grey=0.12)
    f.wear(trousers(f, w.wool, seed=42))
    boots(f, w.leather, 0.2, straps=w.dark)
    f.wear(tunic(f, w.team, hem=f.knee + 0.06, sleeve=0.88, bell=-0.005, seed=41, trim=0.035, loose=1.1))
    belt(f, w.linen, wide=0.08, wound=2, tail=0.3, seed=13)
    gear.plates_on(f, w.dark, "lowerarm", "hand", "l", (0.3, 0.9), 0.03, name="bracer", trim=w.leather)
    turban(f, w.sand, wraps=8, fat=0.027)
    gear.hang(gear.quiver(w.dark, w.pale, w.steel, w.feather), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.wood, w.cord, grip=w.leather), f, "l", turn=180)
    return f, {**EMPTY, **BOW}, {"l": (0.25, -0.2, 1)}, "l"


def crossbowman_b(w):
    f = base("crossbowman_b", age=0.66, face="long", mood="tired", brow=5, skin=("middleage", 0.45), muscle=0.6, weight=0.4, height=0.6, hair=0.024, grey=0.15)
    f.wear(trousers(f, w.wool, seed=44))
    boots(f, w.leather, straps=w.dark)
    jack = f.wear(gear.quilted(tunic(f, w.team_plain, hem=f.knee + 0.18, sleeve=0.92, seed=43, loose=0.3, trim=0, flare=0.09, pleats=6)))
    belt(f, w.dark, buckle=w.brass)
    gear.baldric(f, w.leather, side=-1)
    coif(f, w.sand, layers=jack[:1], face=0.068, soft=True)
    helmet(f, w.steel, w.steel, tall=0.02, spike=False, nasal=False)
    gear.hang(gear.quiver(w.leather, w.pale, w.steel, w.feather, count=9), f, (-0.25, 0.02, f.hip - 0.34), turn=(-8, 8, 0))
    gear.hold(gear.crossbow(w.wood, w.steel, w.cord, w.brass), f, "r")
    return f, {**EMPTY, **CROSSBOW}, {"r": (-0.35, -0.25, 0.9), "l": (0.7, -0.5, 0.6)}, "lr"


def longbowman_b(w):
    f = base("longbowman_b", age=0.54, face="broad", mood="calm", brow=9, skin=("young", 0.55), muscle=0.7, weight=0.44, height=0.56, african=0.4, hair=0.012)
    f.wear(trousers(f, w.linen, seed=46))
    boots(f, w.leather, 0.22, straps=w.dark)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.14, sleeve=0.86, bell=-0.005, seed=45, trim=0.04, loose=1.0))
    f.wear(gear.cuirass(f, w.leather, out=0.02, layers=robe[:1], trim=w.dark, name="jerkin", ridge=0))
    belt(f, w.sand, wide=0.08, wound=2, tail=0.28, seed=15)
    for s in "lr":
        gear.plates_on(f, w.dark, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.leather)
    turban(f, w.sand, wraps=7, fat=0.026)
    gear.hang(gear.quiver(w.dark, w.pale, w.steel, w.feather, count=14), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.pale, w.cord, long=1.78, recurve=False, grip=w.leather), f, "l", turn=180)
    return f, {**EMPTY, **BOW}, {"l": (0.16, -0.12, 1)}, "l"


def fire_archer_b(w):
    f = base("fire_archer_b", age=0.64, face="long", mood="wary", brow=9, skin=("middleage", 0.5), muscle=0.6, weight=0.4, height=0.6, african=0.3, hair=0.024, grey=0.1)
    f.wear(trousers(f, w.wool, seed=48))
    boots(f, w.dark, 0.24, straps=w.leather)
    jack = f.wear(gear.quilted(tunic(f, w.team_plain, hem=f.knee + 0.16, sleeve=0.9, bell=-0.005, seed=47, loose=0.3, trim=0, flare=0.09, pleats=6)))
    belt(f, w.leather, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.dark, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.leather)
    coif(f, w.charcoal, layers=jack[:1], face=0.068, soft=True)
    helmet(f, w.steel, w.brass, tall=0.05, nasal=False)
    gear.hang(gear.quiver(w.leather, w.pale, w.steel, w.ember, count=9), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.wood, w.cord, grip=w.leather), f, "l", turn=180)
    gear.hold(gear.carried(gear.fire_arrow(w.wood, w.steel, w.ember, w.charcoal, w.dark, w.fire)), f, "r")
    return f, {**EMPTY, **BOW, **SPEAR}, {"l": (0.25, -0.2, 1), "r": (-0.25, -0.15, 1)}, "lr"


def javelin_thrower_b(w):
    f = base("javelin_thrower_b", age=0.58, face="falcon", mood="squint", brow=5, skin=("middleage", 0.55), muscle=0.68, weight=0.36, height=0.58, african=0.45, hair=0.016)
    f.wear(trousers(f, w.wool, seed=50))
    boots(f, w.boot, 0.18, straps=w.leather)
    robe = f.wear(tunic(f, w.linen, hem=f.knee + 0.1, sleeve=0.55, seed=49, trim=0.035, band=False))
    coat = f.wear(tunic(f, w.team, hem=f.crotch - 0.12, sleeve=0.1, seed=51, loose=0.8, trim=0.035, neck=0.035, name="vest", over=robe[:1], slit=True))
    belt(f, w.dark, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.5, 0.92), 0.016, name="bracer", trim=w.dark, cover=320)
    headcloth(f, w.team_plain, w.brass_cord, layers=coat[:1], seed=9)
    gear.hold(gear.spear(w.wood, w.steel, long=1.55, head=0.18, below=0.72), f, "r")
    for k in (-1, 1):
        gear.hold(gear.spear(w.wood, w.steel, long=1.5, head=0.18, below=0.7), f, "l", tilt=3 * k, turn=90)
    gear.strap(gear.shield("round", painted(0.26), w.wood, w.leather, w.brass, 0.26), f)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": (-0.1, 0.2, 1), "l": (0.15, 0.1, 1)}, "lr"


def heavy_infantry_b(w):
    f = base("heavy_infantry_b", age=0.55, face="lean", mood="grim", brow=9, skin=("young", 0.45), muscle=0.88, weight=0.46, height=0.7, african=0.3, hair=0.02)
    f.wear(trousers(f, w.linen, seed=52, greaves=True))
    boots(f, w.boot, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.1, sleeve=0.9, bell=-0.005, flare=0.09, pleats=6, name="hauberk", loose=0.5, trim=0))
    f.wear(skirt(f, w.team, f.waist - 0.02, f.knee + 0.2, trim=0.05, slit=True, seed=53, name="surcoat")[:1])
    plate = f.wear(gear.cuirass(f, w.blue_steel, out=0.018, layers=hauberk[:1], trim=w.brass))
    gear.mirror(f, w.blue_steel, w.brass, plate[:1])
    belt(f, w.leather, buckle=w.brass, wide=0.055)
    gloves(f, w.leather)
    for s in "lr":
        gear.lames(f, w.blue_steel, s, count=4, trim=w.brass, size=0.1)
        gear.plates_on(f, w.blue_steel, "lowerarm", "hand", s, (0.2, 0.92), 0.022, name="bracer", trim=w.brass)
        gear.plates_on(f, w.blue_steel, "calf", "foot", s, (0.2, 0.86), 0.005, cover=220, trim=w.brass)
    coif(f, w.mail, layers=[hauberk[0], plate[0]])
    helmet(f, w.blue_steel, w.brass, tall=0.06, cheeks=True, plume=w.team_plain)
    gear.hold(gear.mace(w.steel), f, "r")
    gear.strap(gear.shield("round", painted(0.34), w.wood, w.blue_steel, w.brass, 0.34), f)
    return f, {**EMPTY, **LOWERED, **SHIELD}, {"r": (-0.3, -0.85, -0.2), "l": UP}, "lr"


def halberdier_b(w):
    f = base("halberdier_b", age=0.66, face="round", mood="squint", brow=5, skin=("middleage", 0.45), muscle=0.78, weight=0.48, height=0.58, african=0.25, hair=0.028, grey=0.18)
    f.wear(trousers(f, w.charcoal, seed=54))
    boots(f, w.leather, 0.24, straps=w.dark)
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch - 0.16, sleeve=0.55, flare=0.1, pleats=5, name="hauberk", loose=0.5, trim=0))
    coat = f.wear(tunic(f, w.team, hem=f.knee + 0.08, sleeve=0.12, slit=True, name="surcoat", loose=0.9, seed=55, over=hauberk[:1], trim=0.045, neck=0.035))
    belt(f, w.linen, wide=0.085, wound=2, tail=0.3, seed=17)
    for s in "lr":
        gear.lames(f, w.steel, s, count=3, trim=w.brass, size=0.094)
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.25, 0.92), 0.018, name="bracer", trim=w.steel, cover=320)
    coif(f, w.mail, layers=coat[:1])
    brimmed(f, w.steel, trim=w.steel)
    gear.hold(gear.axe(w.wood, w.blade, long=2.15, size=0.24, spike=True, below=1.06), f, "r")
    return f, {**EMPTY, **SPEAR}, {"r": UP}, "r"


def engineer_b(w):
    f = base("engineer_b", age=0.5, face="lean", mood="calm", brow=9, skin=("young", 0.5), muscle=0.72, weight=0.4, height=0.6, african=0.55, hair=0.008)
    f.wear(trousers(f, w.linen, seed=56))
    boots(f, w.boot, 0.18, straps=w.leather)
    shirt = f.wear(tunic(f, w.olive_trim, hem=f.knee + 0.16, sleeve=0.5, seed=57, trim=0.03, band=False))
    jerkin = f.wear(gear.cuirass(f, w.leather, out=0.02, layers=shirt[:1], trim=w.dark, name="jerkin", ridge=0))
    belt(f, w.dark, buckle=w.brass, wide=0.055)
    gear.hang(gear.hammer(w.wood, w.steel, 0.34, 0.09, 0.035), f, (0.2, -0.08, f.hip + 0.02), turn=(180, 0, 0))
    gear.hang(gear.bag(w.leather, w.brass, (0.16, 0.08, 0.14)), f, (-0.17, -0.12, f.hip + 0.06), turn=(0, 0, -45))
    headcloth(f, w.team_plain, w.cord, layers=[shirt[0], jerkin[0]], seed=12)
    gear.hold(gear.hammer(w.wood, w.steel, 0.82, 0.17, 0.085), f, "r", slide=-0.1)
    return f, {**EMPTY, **LOWERED, **ON_HIP}, {"r": (-0.3, -0.85, -0.3)}, "r"


def mercenary_b(w):
    f = base("mercenary_b", age=0.64, face="long", mood="stern", brow=9, skin=("middleage", 0.25), muscle=0.9, weight=0.46, height=0.7, african=0.1, asian=0.35, hair=0.03, grey=0.05)
    f.wear(trousers(f, w.charcoal, seed=58))
    boots(f, w.leather, 0.24, straps=w.dark)
    coat = f.wear(tunic(f, w.indigo, hem=f.knee + 0.12, sleeve=0.88, bell=-0.005, seed=59, loose=0.9, trim=0.04, slit=True))
    f.wear(gear.lamellar(f, w.steel, w.dark, low=f.hip + 0.03, out=0.008, wide=0.034, tall=0.06)[:1])
    belt(f, w.team_plain, wide=0.08, wound=2, tail=0.3, seed=19)
    gloves(f, w.dark)
    gear.lames(f, w.steel, "l", count=4, trim=w.steel, size=0.098)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.25, 0.92), 0.03, name="bracer", trim=w.steel, cover=320)
    coif(f, w.mail, layers=coat[:1])
    helmet(f, w.steel, w.brass, tall=0.1, nasal=False, cheeks=True)
    gear.hang(gear.scabbard(w.dark, w.steel, 0.4, 0, 0.045, w.leather), f, (0.19, -0.05, f.hip + 0.06), turn=(20, 0, 0))
    gear.hold(gear.axe(w.wood, w.blade, long=1.35, size=0.2, double=True, below=0.62), f, "r")
    return f, {**EMPTY, **AXE}, {"r": (0.35, 0.32, 1), "l": (0.35, 0.32, 1)}, "lr"


def villager_b(w):
    f = base("villager_b", hair=0, male=0.0, age=0.5, face="soft", brow=8, skin=("young", 0.35), muscle=0.45, weight=0.45, height=0.5)
    f.wear(trousers(f, w.linen, seed=5))
    boots(f, w.leather, 0.1, straps=w.dark)
    dress = f.wear(tunic(f, w.olive_trim, hem=f.ankle + 0.1, sleeve=0.92, seed=16, loose=1.1, trim=0.035, pleats=12, flare=0.13))
    belt(f, w.rust, wide=0.075, wound=2, tail=0.3)
    headcloth(f, w.linen, w.rust, layers=dress[:1], seed=6, open_=50, sides=0.42, back=0.62, fillet=True)
    return f, {**EMPTY}, {}, ""


def longbowman(w):
    f = base("longbowman", age=0.6, face="long", mood="squint", brow=5, skin=("middleage", 0.3), muscle=0.65, weight=0.4, height=0.6, hair=0.02, grey=0.05)
    f.wear(trousers(f, w.wool, seed=17))
    boots(f, w.boot, 0.24, straps=w.leather)
    jack = f.wear(gear.quilted(tunic(f, w.sand, hem=f.crotch - 0.1, sleeve=0.9, bell=-0.005, seed=18, loose=0.3, trim=0, flare=0.08, pleats=5)))
    coat = f.wear(tunic(f, w.team, hem=f.crotch - 0.16, sleeve=0.1, seed=19, loose=0.7, trim=0.035, neck=0.035, name="tabard", over=jack[:1], slit=True))
    belt(f, w.leather, buckle=w.brass)
    gear.baldric(f, w.dark, side=1)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.dark)
    coif(f, w.olive, layers=coat[:1], face=0.068, soft=True)
    gear.hang(gear.quiver(w.leather, w.pale, w.steel, w.feather, count=14), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.pale, w.cord, long=1.78, recurve=False, grip=w.leather), f, "l", turn=180)
    return f, {**EMPTY, **BOW}, {"l": (0.16, -0.12, 1)}, "l"


def crossbowman(w):
    f = base("crossbowman", age=0.58, face="broad", mood="wary", brow=9, skin=("middleage", 0.3), muscle=0.65, weight=0.42, hair=0.008)
    f.wear(trousers(f, w.charcoal, seed=20))
    boots(f, w.boot, straps=w.leather)
    jack = f.wear(gear.quilted(tunic(f, w.team_plain, hem=f.knee + 0.14, sleeve=0.92, seed=21, loose=0.3, trim=0, flare=0.09, pleats=6)))
    belt(f, w.leather, buckle=w.brass)
    gear.baldric(f, w.dark, side=-1)
    coif(f, w.mail, layers=jack[:1])
    brimmed(f, w.steel, trim=w.steel)
    gear.hang(gear.quiver(w.dark, w.pale, w.steel, w.feather, count=9), f, (-0.25, 0.02, f.hip - 0.34), turn=(-8, 8, 0))
    gear.hold(gear.crossbow(w.wood, w.steel, w.cord, w.brass), f, "r")
    return f, {**EMPTY, **CROSSBOW}, {"r": (-0.35, -0.25, 0.9), "l": (0.7, -0.5, 0.6)}, "lr"


def fire_archer(w):
    f = base("fire_archer", age=0.52, face="lean", mood="stern", brow=5, skin=("young", 0.55), muscle=0.55, weight=0.36, african=0.35, hair=0.007)
    f.wear(trousers(f, w.charcoal, seed=22))
    boots(f, w.boot, 0.22, straps=w.leather)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.08, sleeve=0.88, bell=-0.005, seed=23, trim=0.035))
    jerkin = f.wear(gear.cuirass(f, w.leather, out=0.02, layers=robe[:1], trim=w.dark, name="jerkin", ridge=0))
    belt(f, w.dark, buckle=w.brass)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.dark)
    headcloth(f, w.charcoal, w.brass_cord, layers=[robe[0], jerkin[0]], seed=8)
    gear.hang(gear.quiver(w.dark, w.pale, w.steel, w.ember, count=9), f, (-0.25, 0.0, f.hip - 0.3), turn=(-10, 10, 0))
    gear.hold(gear.bow(w.wood, w.cord, grip=w.leather), f, "l", turn=180)
    gear.hold(gear.carried(gear.fire_arrow(w.wood, w.steel, w.ember, w.charcoal, w.dark, w.fire)), f, "r")
    return f, {**EMPTY, **BOW, **SPEAR}, {"l": (0.25, -0.2, 1), "r": (-0.25, -0.15, 1)}, "lr"


def javelin_thrower(w):
    f = base("javelin_thrower", age=0.5, face="lean", mood="wary", brow=9, skin=("young", 0.7), muscle=0.7, weight=0.34, african=0.7, hair=0.006)
    f.wear(trousers(f, w.sand, seed=24))
    boots(f, w.leather, 0.1, straps=w.dark)
    f.wear(tunic(f, w.team, hem=f.knee + 0.18, sleeve=0.3, seed=25, trim=0.035, band=False))
    belt(f, w.leather, buckle=w.brass)
    gear.baldric(f, w.leather, side=1)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.55, 0.92), 0.016, name="bracer", trim=w.dark, cover=320)
    turban(f, w.linen, wraps=6, fat=0.024, size=0.8)
    gear.hold(gear.spear(w.wood, w.steel, long=1.55, head=0.18, below=0.72), f, "r")
    for k in (-1, 1):
        gear.hold(gear.spear(w.wood, w.steel, long=1.5, head=0.18, below=0.7), f, "l", tilt=3 * k, turn=90)
    gear.strap(gear.shield("round", painted(0.26), w.wood, w.leather, w.brass, 0.26), f)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": (-0.1, 0.2, 1), "l": (0.15, 0.1, 1)}, "lr"


def shieldman(w):
    f = base("shieldman", age=0.6, face="broad", mood="squint", brow=5, skin=("middleage", 0.35), muscle=0.8, weight=0.46, height=0.6, hair=0.02)
    f.wear(trousers(f, w.wool, seed=26, greaves=True))
    boots(f, w.boot, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.14, sleeve=0.93, flare=0.1, pleats=6, name="hauberk", loose=0.5, trim=0))
    belt(f, w.leather, buckle=w.brass)
    straps = gear.baldric(f, w.leather, side=-1) + gear.baldric(f, w.leather, side=1, out=0.016)
    gear.mirror(f, w.steel, w.brass, [hauberk[0], *straps])
    for s in "lr":
        gear.lames(f, w.steel, s, count=3, trim=w.steel, size=0.092)
        gear.plates_on(f, w.steel, "calf", "foot", s, (0.28, 0.86), 0.005, cover=190, trim=w.steel)
    coif(f, w.mail, layers=hauberk[:1])
    helmet(f, w.steel, w.brass, tall=0.05, cheeks=True)
    gear.hang(gear.scabbard(w.leather, w.brass, 0.62, 0, 0.05, w.dark), f, (0.2, -0.02, f.hip + 0.05), turn=(18, 0, 0))
    gear.hold(gear.spear(w.wood, w.steel, long=1.9, below=1.06), f, "r")
    gear.strap(gear.shield("tower", fabric.painted("tower", CRIMSON, GOLD, 0.46, (0, 0.3, 0.3)), w.wood, w.steel, w.steel, 0.46), f, out=0.085, drop=-0.02)
    return f, {**EMPTY, **SPEAR, **SHIELD}, {"r": UP, "l": UP}, "lr"


def heavy_infantry(w):
    f = base("heavy_infantry", age=0.62, face="broad", mood="grim", brow=5, skin=("middleage", 0.3), muscle=0.9, weight=0.5, height=0.66, hair=0.03)
    f.wear(trousers(f, w.charcoal, seed=27, greaves=True))
    boots(f, w.boot, 0.28)
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.06, sleeve=0.9, bell=-0.005, flare=0.09, pleats=6, name="hauberk", loose=0.5, trim=0))
    f.wear(skirt(f, w.team, f.waist - 0.02, f.knee + 0.14, trim=0.05, slit=True, seed=27, name="surcoat")[:1])
    f.wear(gear.lamellar(f, w.blue_steel, w.team_cord, low=f.hip - 0.02, out=0.008, wide=0.036, tall=0.064)[:1])
    belt(f, w.team_plain, wide=0.08, wound=2, tail=0.26, seed=5)
    gloves(f, w.dark)
    for s in "lr":
        gear.lames(f, w.blue_steel, s, count=5, trim=w.brass, size=0.1)
        gear.plates_on(f, w.blue_steel, "lowerarm", "hand", s, (0.2, 0.92), 0.022, name="bracer", trim=w.brass)
        gear.plates_on(f, w.blue_steel, "calf", "foot", s, (0.2, 0.86), 0.005, cover=220, trim=w.brass)
    coif(f, w.mail, layers=hauberk[:1])
    helmet(f, w.blue_steel, w.brass, tall=0.09, nasal=False, plume=w.team_plain)
    mask(f, w.steel, w.brass)
    gear.hold(gear.mace(w.steel), f, "r")
    gear.strap(gear.shield("round", painted(0.34), w.wood, w.blue_steel, w.brass, 0.34), f)
    return f, {**EMPTY, **LOWERED, **SHIELD}, {"r": (-0.3, -0.85, -0.2), "l": UP}, "lr"


def halberdier(w):
    f = base("halberdier", age=0.58, face="falcon", mood="stern", brow=9, skin=("middleage", 0.35), muscle=0.75, weight=0.42, height=0.62, hair=0.014)
    f.wear(trousers(f, w.linen, seed=28))
    boots(f, w.boot, 0.26)
    robe = f.wear(tunic(f, w.team, hem=f.knee + 0.02, sleeve=0.9, bell=-0.005, slit=True, seed=29, trim=0.045))
    plate = f.wear(gear.cuirass(f, w.steel, out=0.02, layers=robe[:1], trim=w.brass))
    gear.mirror(f, w.steel, w.brass, plate[:1])
    belt(f, w.leather, buckle=w.brass)
    gloves(f, w.leather)
    for s in "lr":
        gear.lames(f, w.steel, s, count=4, trim=w.steel)
        gear.plates_on(f, w.steel, "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.brass)
    coif(f, w.mail, layers=[robe[0], plate[0]])
    helmet(f, w.steel, w.brass, tall=0.06, cheeks=True, nasal=False)
    gear.hold(gear.axe(w.wood, w.blade, long=2.15, size=0.24, spike=True, below=1.06), f, "r")
    return f, {**EMPTY, **SPEAR}, {"r": UP}, "r"


def engineer(w):
    f = base("engineer", age=0.68, face="round", mood="squint", brow=5, skin=("middleage", 0.4), muscle=0.7, weight=0.55, hair=0.03, grey=0.2)
    f.wear(trousers(f, w.wool, seed=30))
    boots(f, w.leather, 0.16, straps=w.dark)
    f.wear(tunic(f, w.sand_trim, hem=f.knee + 0.1, sleeve=0.52, seed=31, trim=0.03, band=False))
    f.wear(gear.apron(f, w.leather, w.dark)[1:])
    belt(f, w.dark, buckle=w.brass)
    gear.hang(gear.hammer(w.wood, w.steel, 0.34, 0.09, 0.035), f, (0.2, -0.08, f.hip + 0.02), turn=(180, 0, 0))
    gear.hang(gear.bag(w.leather, w.brass, (0.16, 0.08, 0.14)), f, (-0.17, -0.12, f.hip + 0.06), turn=(0, 0, -45))
    turban(f, w.team_plain, wraps=6, fat=0.025, size=0.85)
    gear.hold(gear.hammer(w.wood, w.steel, 0.82, 0.17, 0.085), f, "r", slide=-0.1)
    return f, {**EMPTY, **LOWERED, **ON_HIP}, {"r": (-0.3, -0.85, -0.3)}, "r"


def medic(w):
    f = base("medic", age=0.78, face="long", mood="calm", brow=5, skin=("middleage", 0.35), muscle=0.4, weight=0.42, height=0.58, hair=0.05, grey=0.5)
    f.wear(trousers(f, w.linen, seed=32))
    boots(f, w.leather, 0.1)
    under_robe = f.wear(tunic(f, w.linen, hem=f.ankle + 0.1, sleeve=0.92, seed=33, trim=0.035, pleats=10, flare=0.0))
    f.wear(tunic(f, w.green, hem=f.ankle + 0.2, sleeve=0.5, seed=34, trim=0.045, pleats=8, flare=0.03, slit=True, neck=0.035, over=under_robe[:1], name="coat", band=False))
    belt(f, w.team_plain, wide=0.08, wound=2, tail=0.3)
    gear.baldric(f, w.leather, side=-1)
    gear.hang(gear.bag(w.leather, w.brass), f, (-0.24, -0.03, f.hip + 0.08), turn=(0, 0, -75))
    turban(f, w.green, wraps=9, fat=0.03)
    gear.hold(gear.lamp(w.brass, w.glow), f, "l")
    return f, {**EMPTY, **CARRYING}, {"l": (0.1, -0.05, 1)}, "l"


def mercenary(w):
    f = base("mercenary", age=0.6, face="broad", mood="grim", brow=5, skin=("middleage", 0.15), muscle=0.95, weight=0.5, height=0.72, african=0.0, asian=0.05, hair=0.045, color=(0.07, 0.03, 0.012))
    f.wear(trousers(f, w.wool, seed=35))
    boots(f, w.boot, 0.24, straps=w.leather)
    hauberk = f.wear(tunic(f, w.mail, hem=f.crotch - 0.12, sleeve=0.5, flare=0.09, pleats=5, name="hauberk", loose=0.5, trim=0))
    f.wear(tunic(f, w.olive, hem=f.crotch - 0.02, sleeve=0.1, seed=36, loose=0.8, trim=0, neck=0.04, name="jerkin", over=hauberk[:1], slit=True))
    belt(f, w.leather, buckle=w.steel, wide=0.06)
    gear.baldric(f, w.team_plain, side=1, wide=0.09)
    gear.lames(f, w.steel, "r", count=5, trim=w.steel, size=0.098)
    for s in "lr":
        gear.plates_on(f, w.leather, "lowerarm", "hand", s, (0.25, 0.92), 0.018, name="bracer", trim=w.steel, cover=320)
    helmet(f, w.steel, w.steel, tall=0.03, spike=False)
    gear.hang(gear.scabbard(w.dark, w.steel, 0.4, 0, 0.045, w.leather), f, (0.19, -0.05, f.hip + 0.06), turn=(20, 0, 0))
    gear.hold(gear.axe(w.wood, w.blade, long=1.35, size=0.2, double=True, below=0.62), f, "r")
    return f, {**EMPTY, **AXE}, {"r": (0.35, 0.32, 1), "l": (0.35, 0.32, 1)}, "lr"


def infiltrator(w):
    f = base("infiltrator", scalp=True, age=0.45, face="lean", mood="wary", brow=5, skin=("young", 0.4), muscle=0.55, weight=0.3, height=0.52, hair=0)
    f.wear(trousers(f, w.charcoal, seed=37))
    boots(f, w.dark, 0.26, straps=w.boot)
    robe = f.wear(tunic(f, w.charcoal, hem=f.knee + 0.16, sleeve=0.95, bell=-0.005, seed=38, trim=0, slit=True, tight=True))
    f.wear(gear.cuirass(f, w.dark, out=0.012, layers=robe[:1], trim=w.leather, name="jerkin", ridge=0))
    belt(f, w.team_plain, wide=0.07, wound=2, tail=0.35)
    gear.baldric(f, w.leather, side=1, wide=0.03)
    for s in "lr":
        gear.plates_on(f, w.dark, "lowerarm", "hand", s, (0.3, 0.95), 0.03, name="bracer", trim=w.leather, cover=320)
    veil(f, w.charcoal)
    coif(f, w.charcoal, name="hood", layers=robe[:1], face=0.07, out=0.022, over=0.02, chin=0.03, soft=True)
    gear.hang(gear.scabbard(w.dark, w.steel, 0.32, 0.2, 0.04), f, (0.17, -0.1, f.hip + 0.06), turn=(20, 0, 0))
    for s in "lr":
        gear.hold(gear.sword(w.steel, w.dark, w.steel, long=0.32, curve=0.22, wide=0.036, edge=w.blade), f, s, turn=180)
    return f, {**EMPTY, **LOWERED, **LOWERED_LEFT}, {"r": (-0.3, -0.85, -0.3), "l": (0.3, -0.85, -0.3)}, "lr"


def standard_bearer(w):
    f = base("standard_bearer", age=0.55, face="falcon", mood="stern", brow=9, skin=("young", 0.4), muscle=0.7, weight=0.4, height=0.62, hair=0.014)
    f.wear(trousers(f, w.linen, seed=39))
    boots(f, w.boot, 0.26)
    robe = f.wear(tunic(f, w.team, hem=f.knee - 0.02, sleeve=0.9, seed=40, slit=True, trim=0.05))
    f.wear(gear.lamellar(f, w.brass, w.dark, low=f.hip + 0.045, out=0.008, wide=0.03, tall=0.054)[:1])
    belt(f, w.linen, wide=0.1, wound=3, tail=0.34)
    gear.baldric(f, w.leather, side=-1, out=0.02)
    coif(f, w.mail, layers=robe[:1])
    helmet(f, w.steel, w.brass, tall=0.09, plume=w.linen)
    gear.hang(gear.scabbard(w.dark, w.brass, 0.78, 0.18, 0.046, w.leather), f, (0.21, 0.0, f.hip + 0.06), turn=(28, 0, 0))
    gear.hold(gear.banner(w.wood, w.flag, w.brass), f, "r", turn=90)
    return f, {**EMPTY, **SPEAR}, {"r": (-0.03, -0.02, 1)}, "r"


def painted(size, kite=False):
    if kite:
        return fabric.painted("kite", CRIMSON, LINEN, size, (0, 0.12, 0.27))
    return fabric.painted("round", CRIMSON, GOLD, size, (0, 0, 0.44), (0.72, 0.94))


def cape(f, material, layers, long=None, trim=0.05, seed=3):
    """Hangs from the shoulders down the back, behind the arms."""
    long = long or f.neck - f.knee + 0.18
    def bones(co):
        low = smoothstep(f.neck - 0.1, f.waist - 0.1, co[:, 2])
        return {"spine_03": 1 - low, "pelvis": low}
    line = lambda a: (0.125 * math.sin(a), 0.0 - 0.07 * math.cos(a), f.neck - 0.012 - 0.03 * abs(math.sin(a)))
    return drape(f, material, line, (76, 284), long, "cape", layers, slack=2.2, pleats=8, seed=seed, trim=trim, bones=bones, gap=0.016, taut=0.3, arms=False, flare=0.16, free=f.shoulder - 0.07)


# On the move, shafts are lifted off the ground and blades carried upright.
LIFTED = {"upperarm_r": (-0.42, 0.12, -1), "lowerarm_r": (-0.25, -0.85, 0.42), "hand_r": (-0.1, -0.95, 0.2)}
MARCHING = {"militia": (LIFTED, {}), "spearman": (LIFTED, {}), "shieldman": (LIFTED, {}), "halberdier": (LIFTED, {}), "standard_bearer": (LIFTED, {}), "javelin_thrower": (LIFTED, {}), "swordsman": (UPRIGHT, {"r": (-0.1, 0.22, 1)}), "commander": (UPRIGHT, {"r": (-0.12, 0.2, 1)})}


def give(frame, tool):
    """Something the right hand only holds at work; not in pictures of them."""
    for part in gear.hold(tool, frame, "r"):
        part["gear"], part.hide_render = "tool", True


def build(name):
    """Dresses a character. Returns (frame, skeleton, grips): how the arms carry things when standing and on the march,
    to lay over clips."""
    w = Wardrobe()
    import townsfolk
    frame, directions, ups, fists = (globals().get(name) or getattr(townsfolk, name))(w)
    groom(frame.body)
    skeleton, grips = motion.Skeleton(frame.rig), {}
    kind = name.removesuffix("_b")
    arms, tops = MARCHING.get(kind, ({}, {}))
    for when, d, u in (("march", {**directions, **arms}, {**ups, **tops}), ("stand", directions, ups)):
        pose.strike(frame.rig, d, ups=u, fists=fists)
        grips[when] = motion.snapshot(frame.rig, skeleton)
    if kind == "villager":
        give(frame, gear.mattock(fabric.wood(), fabric.steel()))
        pose.strike(frame.rig, directions, fists="r")
        grips["work"] = motion.snapshot(frame.rig, skeleton)
    elif kind in ("archer", "longbowman"):
        give(frame, gear.carried(gear.arrow(w.pale, w.steel, w.feather, 0.9)))
        pose.strike(frame.rig, directions, ups=ups, fists="lr")
        grips["work"] = motion.snapshot(frame.rig, skeleton)
    return frame, skeleton, grips


# Somebody standing around: weight on one leg, never straight. A recording and its moment, and how this one plants the
# feet over it: metres each foot is moved (outwards, ahead) and degrees it is turned out, where the hips go (to the
# left, down), and how far hips and head are turned.
CASUAL = ("82_08", 60, {})
STANDING = {
    "villager": ("137_41", 30, {}),
    "villager_b": ("82_08", 200, dict(l=(-0.03, 0.05, 8), hips=(-0.025, 0.0), look=-14)),
    "militia": ("82_08", 60, dict(r=(0.02, 0.06, 18), hips=(0.03, 0.0), look=12)),
    "spearman": ("137_41", 30, dict(l=(0.02, 0.16, 4), r=(0.03, -0.1, 30), hips=(0.0, 0.015), face=-14, look=10)),
    "swordsman": ("137_41", 120, dict(l=(0.05, 0.13, 10), r=(0.06, -0.12, 32), hips=(0.0, 0.03), face=-12, look=8)),
    "shieldman": ("82_08", 60, dict(l=(0.02, 0.2, 4), r=(0.05, -0.12, 34), hips=(0.01, 0.035), face=-20, look=16)),
    "heavy_infantry": ("82_08", 140, dict(l=(0.07, 0.04, 16), r=(0.07, 0.0, 20), hips=(-0.02, 0.02))),
    "halberdier": ("137_41", 60, dict(l=(-0.03, 0.0, 12), r=(-0.03, 0.0, 12))),
    "royal_guard": ("137_41", 160, dict(l=(0.0, 0.02, 14), r=(0.0, 0.0, 14))),
    "archer": ("137_41", 230, dict(l=(0.05, 0.1, 2), r=(0.07, -0.08, 46), hips=(-0.01, 0.01), face=-26, look=24)),
    "longbowman": ("82_08", 60, dict(l=(0.02, 0.05, 20), r=(0.03, -0.05, 12), hips=(-0.04, 0.0), look=-10)),
    "crossbowman": ("137_41", 200, dict(l=(0.04, 0.12, 6), r=(0.03, -0.08, 26), hips=(0.0, 0.01), face=-10, look=6)),
    "fire_archer": ("82_08", 100, dict(l=(0.04, 0.08, 10), r=(0.05, -0.04, 28), face=-12, look=18)),
    "javelin_thrower": ("137_41", 90, dict(l=(0.03, 0.14, 2), r=(0.04, -0.06, 30), hips=(-0.03, 0.01), face=-8)),
    "engineer": ("82_08", 60, dict(l=(0.03, 0.1, 28), hips=(-0.045, 0.0), face=6, look=-8)),
    "medic": ("137_41", 30, dict(l=(0.0, 0.05, 10), look=14)),
    "mercenary": ("82_08", 60, dict(l=(0.1, 0.06, 22), r=(0.1, -0.02, 26), hips=(0.03, 0.03), look=-12)),
    "infiltrator": ("137_41", 120, dict(l=(0.06, 0.2, 2), r=(0.06, -0.14, 36), hips=(0.0, 0.07), face=-18, look=20)),
    "standard_bearer": ("137_41", 160, dict(l=(-0.01, 0.06, 10), r=(0.0, 0.0, 18), hips=(-0.02, 0.0), look=-6)),
    "commander": ("82_08", 100, dict(l=(0.02, 0.16, 26), r=(0.0, 0.0, 10), hips=(-0.045, 0.005), face=8, look=-12)),
}


def standing_as(name):
    import townsfolk
    return townsfolk.STANDING.get(name) or townsfolk.STANDING.get(name.removesuffix("_b")) or STANDING.get(name) or STANDING.get(name.removesuffix("_b"), CASUAL)


def stand(frame, skeleton, grips, name):
    from clips import planted, supported
    recording, at, way = standing_as(name)
    clip = motion.retarget(motion.Recording(recording), skeleton, 1, 1500)
    # The moment near the wanted one with both feet best planted.
    low = motion.soles(clip)
    off = np.abs(low[..., 2]).max((1, 2)) + np.abs(np.gradient(low, axis=0)).max((1, 2, 3)) * 2 + np.abs(np.arange(len(clip)) - at) * 0.0004
    at = int(np.argmin(off))
    clip = planted(motion.look_ahead(clip, 0.6), at, at + 1, **way)
    clip = motion.hold(clip, grips["stand"], swing=0.15)
    if name.removesuffix("_b") == "crossbowman":
        clip = supported(clip)
    clip.hips[:, :2] -= clip.hips[0, :2]
    motion.put(frame.rig, clip, 0)


# A second man of each of the commonest kinds, so that ranks are not made of twins.
SECOND = ["militia_b", "spearman_b", "swordsman_b", "shieldman_b", "archer_b", "crossbowman_b", "longbowman_b", "fire_archer_b", "javelin_thrower_b", "heavy_infantry_b", "halberdier_b", "engineer_b", "mercenary_b"]
FOOT = [*SECOND, "villager", "villager_b", "militia", "spearman", "swordsman", "shieldman", "heavy_infantry", "halberdier", "royal_guard", "archer", "longbowman", "crossbowman", "fire_archer", "javelin_thrower", "engineer", "medic", "mercenary", "infiltrator", "standard_bearer", "commander"]
