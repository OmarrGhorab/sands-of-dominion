"""A face that fills the screen, at night, lit by one torch. Usage: python closeup.py <name> <folder> <first frame> <last frame> <step> <samples>

Runs where `studio/characters` runs. A frame of 1280x720 takes about a minute on four cores."""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "characters"))
import bpy
from mathutils import Vector

import look
import roster

RATE = 24
TORCH = Vector((-0.55, -0.75, 1.75))


def lamp(kind, where, energy, color, size):
    made = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", kind))
    made.data.energy, made.data.color = energy, color
    setattr(made.data, "size" if kind == "AREA" else "shadow_soft_size", size)
    made.location = where
    made.rotation_euler = (Vector((0, 0, 1.6)) - made.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(made)
    return made


def night(samples):
    look.studio((1280, 720), samples)
    for ob in [o for o in bpy.data.objects if o.type == "LIGHT" or o.name == "floor"]:
        bpy.data.objects.remove(ob)
    sky = bpy.context.scene.world.node_tree.nodes["Background"]
    sky.inputs[0].default_value = (0.010, 0.018, 0.045, 1)
    bpy.context.scene.view_settings.exposure = 0.3
    lamp("AREA", (1.6, 2.2, 3.2), 70, (0.45, 0.6, 1), 0.8)
    return lamp("POINT", TORCH, 16, (1, 0.45, 0.14), 0.05)


def main():
    name, folder = sys.argv[1], Path(sys.argv[2])
    first, last, step, samples = map(int, sys.argv[3:7])
    folder.mkdir(parents=True, exist_ok=True)
    saved = folder / f"{name}.blend"
    if saved.exists():
        bpy.ops.wm.open_mainfile(filepath=str(saved))
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        frame, _, _ = roster.build(name)
        frame.body.modifiers.new("skin only", "MASK").vertex_group = "body"
        bpy.ops.wm.save_as_mainfile(filepath=str(saved))
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE" and "upperarm_l" in o.data.bones)
    torch = night(samples)
    head = rig.pose.bones["head"]
    head.rotation_mode = "XYZ"
    face = rig.matrix_world @ head.head + Vector((0.10, 0, 0.025))
    for index in range(first, last, step):
        t = index / RATE
        torch.data.energy = 16 * (1 + 0.16 * math.sin(t * 13 + 1) + 0.10 * math.sin(t * 31) + 0.07 * math.sin(t * 7.3 + 2))
        torch.location = TORCH + Vector((0.02 * math.sin(t * 9), 0, 0.02 * math.sin(t * 11 + 1)))
        # He breathes, and after a second he looks up.
        turned = min(1, max(0, (t - 1.2) / 1.6))
        head.rotation_euler = (math.radians(1.2 * math.sin(t * 1.9)), math.radians(-14 + 20 * turned * turned * (3 - 2 * turned)), 0)
        bpy.context.view_layer.update()
        look.shoot(folder / f"{index:05}.png", face, 1.28 - 0.05 * t, turn=-16 + 2 * t, pitch=1, lens=85)


main()
