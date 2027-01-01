"""Unpacks the sources of the human body. Usage: python prepare.py <mpfb.zip> <makehuman-data folder>

Eyes, brows, lashes and skins are MakeHuman's system assets, published under CC0. Ubuntu's package holds its meshes as
numpy archives; Blender wants OBJ.

The recordings that `clips.py` and `roster.py` name go to `motion/` as <subject>_<take>.bvh: the CMU Graphics Lab Motion
Capture Database in B. Hahne's BVH conversion."""
import shutil
import sys
from pathlib import Path

import bpy
import numpy as np

HUMAN = Path(__file__).parent / "human"


def to_obj(archive: Path, out: Path) -> None:
    mesh = np.load(archive)
    with out.open("w") as f:
        f.writelines(f"v {x:.5f} {y:.5f} {z:.5f}\n" for x, y, z in mesh["coord"])
        f.writelines(f"vt {u:.5f} {v:.5f}\n" for u, v in mesh["texco"])
        for corners, uvs in zip(mesh["fvert"] + 1, mesh["fuvs"] + 1):
            # A triangle repeats its first corner.
            count = 3 if corners[3] == corners[0] else 4
            f.write("f " + " ".join(f"{a}/{b}" for a, b in list(zip(corners, uvs))[:count]) + "\n")


def main() -> None:
    addon, data = sys.argv[1], Path(sys.argv[2])
    bpy.ops.extensions.package_install_files(filepath=addon, repo="user_default", enable_on_install=True, overwrite=True)
    bpy.ops.wm.save_userpref()
    for kind, name in [("eyes", "high-poly"), ("teeth", "teeth_base"), *(("eyebrows", f"eyebrow{i:03}") for i in range(1, 13)), ("eyelashes", "eyelashes01"), *(("hair", f"short0{i}") for i in range(1, 5))]:
        out = HUMAN / kind / name
        out.mkdir(parents=True, exist_ok=True)
        to_obj(data / kind / name / f"{name}.npz", out / f"{name}.obj")
        for file in (data / kind / name).iterdir():
            if file.suffix in (".mhclo", ".png"):
                shutil.copy(file, out)
    (HUMAN / "skins").mkdir(exist_ok=True)
    for file in [*(data / "skins/textures").glob("*.png"), data / "eyes/materials/brown_eye.png"]:
        shutil.copy(file, HUMAN / "skins")


main()
