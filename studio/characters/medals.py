"""The medals of the ranks, one for every division.
Usage: python medals.py <out folder> [<name>...] [--samples 96] [--size 128]

Each differs in its device and the points of its star as well as in metal, so that colour alone never tells them apart.
The devices are the ones of `client/src/ui/art/heraldry.ts`, struck in relief."""
import argparse
import math
import re
import sys
import tempfile
from pathlib import Path

import bpy
import addon_utils  # Comes with bpy.
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import fabric
from cloth import finish
from orders import picture
from things import gilt, hoop, put, slab, turned

HERALDRY = Path(__file__).parents[2] / "client/src/ui/art/heraldry.ts"
# Metal (gilt where there is none), enamel, device, points of the star behind the disc, divisions.
RANKS = {
    "bronze": ((0.62, 0.27, 0.1), (0.09, 0.03, 0.012), "gate", 0, 3),
    "silver": ((0.74, 0.76, 0.8), (0.035, 0.055, 0.08), "horse", 0, 3),
    "gold": (None, (0.16, 0.06, 0.008), "sabres", 8, 3),
    "emerald": (None, (0.006, 0.12, 0.05), "palm", 8, 3),
    "emir": (None, (0.26, 0.01, 0.018), "falcon", 12, 0),
    "sultan": (None, (0.06, 0.014, 0.2), "iron_regent", 16, 0),
}


def device(name, metal, hollow):
    """A drawing of 100 x 100 as a relief one metre wide, its face to the viewer. Engraved lines are left out: a medal is
    shown too small for them."""
    drawing = re.search(rf"^  {name}: `(.*)`,$", HERALDRY.read_text(), re.M).group(1)
    for k, (tag, rest) in enumerate(re.findall(r"<(path|circle)([^>]*)/>", drawing)):
        kind = re.search(r'class="(\w)"', rest)
        if kind and kind.group(1) == "c":
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".svg") as file:
            file.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><{tag}{rest}/></svg>')
            file.flush()
            before = set(bpy.data.objects)
            bpy.ops.import_curve.svg(filepath=file.name)
        for curve in set(bpy.data.objects) - before:
            # The importer works in the 90 dots per inch of old drawing programs.
            unit = 90 / 0.0254 / 100
            shape = curve.data
            if kind and kind.group(1) == "l":
                shape.dimensions, shape.fill_mode = "3D", "FULL"
                shape.bevel_depth = float(re.search(r'stroke-width="([\d.]+)"', rest).group(1)) / 2 / 100 / unit
            else:
                shape.dimensions, shape.fill_mode = "2D", "BOTH"
                shape.extrude, shape.bevel_depth, shape.bevel_resolution = 0.03 / unit, 0.012 / unit, 2
            shape.resolution_u = 16
            mesh = bpy.data.meshes.new_from_object(curve.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            at = np.array([v.co for v in mesh.vertices]) * unit
            mesh.vertices.foreach_set("co", np.c_[at[:, 0] - 0.5, -at[:, 2] - 0.004 * k, at[:, 1] - 0.5].ravel())
            mesh.materials.clear()
            ob = bpy.data.objects.new("device", mesh)
            bpy.context.scene.collection.objects.link(ob)
            bpy.data.objects.remove(curve)
            yield finish(ob, hollow if kind and kind.group(1) == "h" else metal, 0, smooth=False)


def medal(rank, division):
    """The first division has three stones below the disc and the third has one. Ranks without divisions have none."""
    color, field, name, points, _ = RANKS[rank]
    metal = gilt(0.05) if color is None else fabric.steel(rank, color, 0.2, 0.0, 0.05)
    r = 0.43 if points else 0.5
    if points:
        slab("star", [(math.sin(k * math.pi / points) * s, math.cos(k * math.pi / points) * s) for k in range(points * 2) for s in ((0.56, 0.44)[k % 2],)], 0.06, metal, 0.015)
    enamel = fabric.plain("enamel", field, 0.12)
    put([turned("disc", [(0, 0.03), (r - 0.05, 0.03), (r - 0.04, 0.08), (r, 0.08), (r + 0.02, 0.05), (r + 0.02, 0)], metal), turned("enamel", [(0, 0.045), (r - 0.05, 0.045)], enamel), *put([hoop(r - 0.02, 0.026, metal)], (0, 0, 0.08))], turn=(90, 0, 0))
    put(list(device(name, metal, enamel)), (0, -0.07, 0), scale=(r - 0.05) * 1.42)
    stones = 4 - division if division else 0
    gem = fabric.plain("gem", tuple(min(1, c * 3.2 + 0.02) for c in field), 0.06)
    for i in range(stones):
        x = (i - (stones - 1) / 2) * 0.25
        low = -0.66 - 0.02 * (stones == 3 and i == 1)
        slab("setting", [(x, low - 0.125), (x - 0.105, low), (x, low + 0.125), (x + 0.105, low)], 0.07, metal, 0.015)
        put([slab("stone", [(0, -0.075), (-0.062, 0), (0, 0.075), (0.062, 0)], 0.06, gem, 0.02)], (x, -0.045, low))
    return dict(turn=-10, pitch=6)


MEDALS = {f"{rank}-{k + 1}" if divisions else rank: (rank, k + 1 if divisions else 0) for rank, (*_, divisions) in RANKS.items() for k in range(divisions or 1)}


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("names", nargs="*", default=list(MEDALS))
    options.add_argument("--samples", type=int, default=96)
    options.add_argument("--size", type=int, default=128)
    args = options.parse_args()
    for name in args.names:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        addon_utils.enable("io_curve_svg")
        picture(args.out / f"{name}.webp", args.size, args.samples, exposure=-0.1, **medal(*MEDALS[name]))
        print("##", name, flush=True)
