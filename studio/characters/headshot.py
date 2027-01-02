"""The pictures of units that the game's panels show: faces of people and beasts, and the engines as they stand.
Usage: python headshot.py <folder with portraits> <out folder> <name>..."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import fabric
import look

SIZE = 192
MODELS = Path(__file__).parents[2] / "client/public/models"
ENGINES = ["catapult", "trebuchet", "battering_ram", "siege_tower", "ballista", "mobile_shield"]
#: How far the camera stands from the head of an animal, in metres, and how far back from the head it looks.
BEASTS = {"gazelle": (1.95, 0.0, 0.1), "lion": (2.15, 0.06, -0.02)}


def dress():
    """The models carry only colours per part, so they get the same materials as the gear of people."""
    plank, hide = lambda key, tone: fabric.wood(key, tone), lambda key, tone: fabric.leather(key, tone, 0.1)
    made = {
        "wood": plank("plank", (0.2, 0.115, 0.055)), "wood_dark": plank("beam", (0.1, 0.055, 0.028)), "trunk": plank("log", (0.14, 0.085, 0.045)),
        "metal": fabric.steel("iron", (0.2, 0.2, 0.21), 0.4, 0.5), "brass": fabric.brass(), "leather": fabric.leather("strap"), "hide": hide("skins", (0.16, 0.085, 0.045)),
        "rock": hide("stone", (0.24, 0.2, 0.15)), "cloth": hide("canvas", (0.42, 0.34, 0.23)), "team": hide("banner", (0.15, 0.012, 0.01)),
    }
    for ob in bpy.data.objects:
        for slot in ob.material_slots:
            slot.material = made[slot.material.name.split(".")[0]]


def picture(path, *shot, **way):
    look.studio((SIZE * 2, SIZE * 2), 48)
    large = path.with_suffix(".png")
    look.shoot(large, *shot, pitch=way.pop("pitch", 3), lens=85, **way)
    Image.open(large).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS).save(path, quality=86, method=6)
    large.unlink()


def headshot(folder, out, name):
    bpy.ops.wm.open_mainfile(filepath=str(folder / f"{name}.blend"))
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE" and "upperarm_l" in o.data.bones)
    head = rig.pose.bones["head"]
    turn = rig.matrix_world.to_3x3() @ head.matrix.to_3x3() @ head.bone.matrix_local.to_3x3().inverted()
    ahead = turn @ Vector((0, -1, 0))
    picture(out / f"{name}.webp", rig.matrix_world @ head.head + Vector((0, 0, 0.055)), 0.98, turn=math.degrees(math.atan2(ahead.x, -ahead.y)) - 22)


def beast(folder, out, name):
    bpy.ops.wm.open_mainfile(filepath=str(folder / f"{name}.blend"))
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    head = rig.pose.bones["head"]
    away, back, up = BEASTS[name]
    picture(out / f"{name}.webp", rig.matrix_world @ head.head.lerp(head.tail, 0.5 - back) + Vector((0, 0, up)), away, turn=-32)


def engine(out, name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
    dress()
    corners = [ob.matrix_world @ Vector(corner) for ob in bpy.data.objects if ob.type == "MESH" for corner in ob.bound_box]
    low, high = (Vector(pick(c[i] for c in corners) for i in range(3)) for pick in (min, max))
    picture(out / f"{name}.webp", (low + high) / 2, max((high - low).length * 1.85, (high - low).z * 2.95), turn=-40, pitch=14)


if __name__ == "__main__":
    for unit in sys.argv[3:]:
        if unit in ENGINES:
            engine(Path(sys.argv[2]), unit)
        else:
            (beast if unit in BEASTS else headshot)(Path(sys.argv[1]), Path(sys.argv[2]), unit)
