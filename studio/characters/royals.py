"""The rulers of the portraits outdoors: on horseback with their army, and on foot with bound hands once they are taken.
What tells them apart is what the portraits show. The cloak and the saddlecloth have the colour of their side."""
import math

import numpy as np

import fabric
import gear
from cloth import belt, boots, finish, gloves, rigid, trousers, tunic
from riders import REIN, SEAT, SWORD, Steed, mounted
from roster import EMPTY, GOLD, UP, base, cape
from rulers import WHO, aldric_head, dye, fur, idris_head, jalal_head, nahar_head, rashid_head, riches, tamira_head, zahra_head

# Both hands before the belt, one wrist over the other.
BOUND = {"upperarm_l": (0.16, -0.16, -1), "lowerarm_l": (-0.6, -0.72, -0.34), "hand_l": (-0.55, -0.75, -0.35), "upperarm_r": (-0.16, -0.16, -1), "lowerarm_r": (0.6, -0.72, -0.3), "hand_r": (0.55, -0.75, -0.3)}

# The robe as in the portrait: colour, trim, seed, and how wide the trim is.
ROBE = {
    "player": ((0.17, 0.016, 0.014), GOLD, 2, 0.04), "falcon": ((0.1, 0.016, 0.012), GOLD, 14, 0.045), "architect": ((0.46, 0.4, 0.3), (0.05, 0.14, 0.14), 33, 0.035), "merchant": ((0.13, 0.03, 0.17), GOLD, 12, 0.05),
    "scorpion": ((0.03, 0.026, 0.026), (0.2, 0.12, 0.04), 38, 0.03), "sand_queen": ((0.3, 0.085, 0.02), GOLD, 21, 0.05),
}
HEAD = {"player": zahra_head, "falcon": rashid_head, "architect": idris_head, "merchant": jalal_head, "scorpion": nahar_head, "sand_queen": tamira_head}
STEED = {
    "player": Steed("white", armor="royal", seed=11, blaze=0), "falcon": Steed("bay", seed=12), "architect": Steed("grey", seed=13, blaze=0), "merchant": Steed("chestnut", armor="royal", seed=14),
    "scorpion": Steed("black", seed=15, blaze=0), "iron_regent": Steed("black", armor="plates", rear=False, breast=False, seed=16, blaze=0), "sand_queen": Steed("dun", "camel", seed=17),
}


def robe_of(f, key, hem, **how):
    color, trim, seed, wide = ROBE[key]
    return f.wear(tunic(f, dye("robe", color, trim=trim), hem=hem, seed=seed, trim=wide, **how))


def ride(w, key):
    """In the saddle, a blade in the right hand."""
    r, (name, looks) = riches(), WHO[key]
    f = mounted(w, STEED[key], name, **looks)
    f.wear(trousers(f, w.charcoal if key in ("scorpion", "iron_regent") else w.linen, seed=71, greaves=key == "iron_regent"))
    boots(f, w.boot, 0.28)
    if key == "iron_regent":
        return regent(f, w, r)
    robe = robe_of(f, key, f.knee - 0.02 if key == "architect" else f.knee + 0.05, sleeve=0.92, bell=-0.005, slit=True, pleats=11, flare=0.22)
    layers = robe[:1]
    if key == "player":
        layers = [robe[0], f.wear(gear.lamellar(f, r["gold"], w.leather, low=f.hip + 0.05, out=0.008)[:1])[0]]
    elif key == "scorpion":
        layers = [robe[0], f.wear(gear.lamellar(f, w.blue_steel, w.dark, low=f.hip + 0.05, out=0.006)[:1])[0]]
    elif key == "falcon":
        layers = [robe[0], f.wear(gear.cuirass(f, w.leather, out=0.014, layers=robe[:1], trim=r["gold"], name="jerkin", ridge=0))[0]]
    elif key == "sand_queen":
        layers = [robe[0], f.wear(gear.cuirass(f, r["gold"], out=0.02, layers=robe[:1], trim=w.leather))[0]]
    belt(f, w.linen if key in ("falcon", "architect") else w.leather, wide=0.09, **(dict(wound=3, tail=0.35) if key in ("falcon", "architect") else dict(buckle=r["gold"])))
    if key not in ("architect", "merchant"):
        for s in "lr":
            gear.plates_on(f, w.blue_steel if key == "scorpion" else r["gold"], "lowerarm", "hand", s, (0.3, 0.92), 0.03, name="bracer", trim=w.dark)
    layers += cape(f, w.team, layers, long=1.05, seed=9)[:1]
    HEAD[key](f, r, layers)
    if key == "architect":
        arm = gear.mace(r["gold"])
    else:
        arm = gear.sword(w.steel, w.dark, r["gold"], long=0.88, curve=0.3 if key == "scorpion" else 0.24, wide=0.048, edge=w.blade)
    gear.hold(arm, f, "r", turn=180)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def regent(f, w, r):
    """Aldric wears the colour of his side on the surcoat as well, and rides in plate."""
    hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.08, sleeve=0.9, bell=-0.005, flare=0.2, pleats=6, name="hauberk", loose=0.5, trim=0, slit=True))
    coat = f.wear(tunic(f, w.team, hem=f.knee + 0.12, sleeve=0.14, name="surcoat", seed=8, over=hauberk[:1], trim=0.04, neck=0.035, slit=True, flare=0.2))
    belt(f, w.dark, buckle=r["gold"], wide=0.055)
    gloves(f, w.dark)
    for s in "lr":
        gear.plates_on(f, w.steel, "lowerarm", "hand", s, (0.2, 0.92), 0.022, name="bracer", trim=r["gold"])
        gear.plates_on(f, w.steel, "calf", "foot", s, (0.1, 0.86), 0.005, cover=220, trim=r["gold"])
    back = cape(f, dye("cloak", (0.06, 0.068, 0.08), coarse=1.8), coat[:1], long=1.05)
    hood = aldric_head(f, w, r, coat)
    fur(f, [coat[0], hood[1], back[0]], (0.07, 0.055, 0.042))
    gear.hold(gear.sword(w.steel, w.dark, r["gold"], long=0.96, wide=0.056, edge=w.blade), f, "r", turn=180)
    return f, {**EMPTY, **SEAT, **REIN, **SWORD}, {"r": (-0.15, -0.1, 1), "l": UP}, "lr"


def walk(w, key):
    """Without horse, blade and cloak. The sash in the colour of their side is all they were left."""
    r, (name, looks) = riches(), WHO[key]
    f = base(name, **looks)
    f.wear(trousers(f, w.charcoal if key in ("scorpion", "iron_regent") else w.linen, seed=71))
    boots(f, w.boot, 0.24)
    if key == "iron_regent":
        hauberk = f.wear(tunic(f, w.mail, hem=f.knee + 0.06, sleeve=0.9, name="hauberk", flare=0.1, pleats=5, loose=0.5, trim=0))
        coat = f.wear(tunic(f, dye("surcoat", (0.035, 0.05, 0.075), trim=GOLD), hem=f.knee - 0.02, sleeve=0.14, name="surcoat", seed=8, over=hauberk[:1], trim=0.04, neck=0.035))
        hood = aldric_head(f, w, r, coat)
        fur(f, [coat[0], hood[1]], (0.07, 0.055, 0.042))
    else:
        robe = robe_of(f, key, f.ankle + 0.16, sleeve=0.95, flare=0.16)
        HEAD[key](f, r, robe[:1])
    belt(f, w.team_plain, wide=0.1, wound=3, tail=0.4)
    bind(f, w)
    return f, {**EMPTY, **BOUND}, {}, "lr"


def bind(f, w, turns=3):
    """Rope around both wrists."""
    rope = fabric.plain("rope", (0.34, 0.25, 0.14), 0.9)
    for s in "lr":
        elbow, wrist = f.bone(f"lowerarm_{s}"), f.bone(f"hand_{s}")
        way = (wrist - elbow) / np.linalg.norm(wrist - elbow)
        side = np.cross(way, [0, 0, 1.0]); side /= np.linalg.norm(side)
        up = np.cross(side, way)
        near = f.skin[np.linalg.norm(f.skin - wrist, axis=1) < 0.07]
        near = near[np.abs((near - wrist) @ way + 0.012) < 0.012] - wrist
        line = []
        for a in np.linspace(0, 2 * math.pi * turns, 40 * turns):
            out = side * math.cos(a) + up * math.sin(a)
            line.append(wrist + way * (-0.024 + 0.0115 * a / (2 * math.pi)) + out * (max(0.02, (near @ out).max()) + 0.006))
        rigid(finish(gear.sweep("rope", line, [0.0062] * len(line), 8), rope, 0), f, f"lowerarm_{s}")


KEYS = list(WHO)
RIDING = {"ruler" if key == "player" else f"ruler_{key}": key for key in KEYS}
TAKEN = {"captive" if key == "player" else f"captive_{key}": key for key in KEYS}
