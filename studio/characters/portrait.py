"""Pictures of characters. Usage: python portrait.py <folder> <name>... [--samples 32] [--size 600x960] [--close]"""
import argparse
import sys
import time
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import animal
import look
import riders
import roster
import royals
import tack
from cloth import under

options = argparse.ArgumentParser()
options.add_argument("folder", type=Path)
options.add_argument("names", nargs="+")
options.add_argument("--samples", type=int, default=32)
options.add_argument("--size", default="600x960")
options.add_argument("--close", action="store_true")
args = options.parse_args()
for name in args.names:
    start = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mounted, grips = name in [*riders.RIDERS, *royals.RIDING, *riders.ALONE], {}
    if name in riders.ALONE:
        steed = riders.ALONE[name]
        rig, parts, flesh = getattr(animal, steed.kind)(steed.color, seed=steed.seed, blaze=steed.blaze)
        mount = tack.Mount(rig, parts[0], flesh, under([parts[0]]))
    elif mounted:
        frame, skeleton, grips, mount, place = riders.build(name)
        grips["place"] = np.array(place)
    else:
        frame, skeleton, grips = roster.build(name)
        roster.stand(frame, skeleton, grips, name)
    np.savez(args.folder / f"{name}.npz", **grips)
    if name not in riders.ALONE:
        frame.body.modifiers.new("skin only", "MASK").vertex_group = "body"
    bpy.ops.wm.save_as_mainfile(filepath=str(args.folder / f"{name}.blend"))
    look.kindle()
    look.studio(tuple(map(int, args.size.split("x"))), args.samples)
    # Far enough away that the tip of the weapon is in the picture too.
    tall = max((ob.matrix_world @ v.co).z for ob in look.shown() for v in ob.data.vertices)
    if mounted:
        high = max(3.9 if mount.top(0) < 1.8 else 4.5, tall + 0.75)
        look.shoot(args.folder / f"{name}.png", (0, -0.2, high / 2 - 0.53), high / 36 * 70, turn=-50, pitch=7)
    else:
        high = max(2.68, tall + 0.5)
        look.shoot(args.folder / f"{name}.png", (0, 0, high / 2 - 0.33), high / 36 * 70)
    if args.close:
        look.shoot(args.folder / f"{name}.close.png", (0, 0, 1.6), 1.9, turn=-20, pitch=4)
    print("##", name, round(time.time() - start, 1), flush=True)
