"""Faces that fill the screen: people of the game at night by a flame, and two rulers at dusk.
Usage: python closeup.py <act> <folder> [--size 1536x643] [--samples 24] [--rate 12] [--from 0] [--to seconds]

Runs where `studio/characters` runs. Building somebody takes about a minute and a half, and a frame about 20 seconds on four
cores, so the faces are drawn at half the speed of the film and filled up when it is cut."""
import argparse
import importlib
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "characters"))
import bpy
import numpy as np
from mathutils import Vector

import look
import people
import pose
import roster
import rulers

ease = lambda t: (lambda s: s * s * (3 - 2 * s))(min(1.0, max(0.0, t)))
flicker = lambda t: 1 + 0.16 * math.sin(t * 13 + 1) + 0.10 * math.sin(t * 31) + 0.07 * math.sin(t * 7.3 + 2)

# Who is filmed, for how long, and how: eyes and head are degrees to the side and up over time, `shut` the moments of a
# blink. `flame` is where the fire is and its strength, `moon` the light from behind, `camera` turn, pitch, distance, and what each
# becomes.
ACTS = {
    "guard": dict(who="militia_b", seconds=4.2, flame=((-0.5, -0.75, 1.72), lambda t: 23 * flicker(t)), moon=90, shut=[1.5, 3.3], head=lambda t: (-12 + 9 * ease((t - 1.5) / 1.4), -13 + 12 * ease((t - 1.4) / 1.5)), eyes=lambda t: (4 * ease((t - 1.2) / 0.3), 2), camera=((-14, 1, 1.22), (-9, 1, 1.12))),
    "archer": dict(who="archer", seconds=5, flame=((0.42, -1.05, 1.56), lambda t: 34 * flicker(t * 0.6)), moon=300, shut=[0.9, 2.1, 4.3], head=lambda t: (10 - 5 * ease(t / 5), 1 + 1.5 * math.sin(t * 1.6)), eyes=lambda t: (-9 + 15 * ease((t - 2.15) / 0.18) - 5 * ease((t - 3.4) / 0.15), 1), camera=((18, -3, 1.2), (14, -2, 1.1))),
    "fire": dict(who="fire_archer", seconds=4.2, flame=((-0.32, -0.62, 1.5), lambda t: 0 if t < 1.1 else flicker(t) * (17 * ease((t - 1.1) / 0.5) + 26 * math.exp(-((t - 1.32) / 0.16) ** 2))), moon=110, shut=[0.5, 1.45], head=lambda t: (-14 + 9 * ease((t - 2.1) / 0.9), -9 + 11 * ease((t - 2.2) / 0.9)), eyes=lambda t: (-4 + 4 * ease((t - 2) / 0.3), -5 + 7 * ease((t - 2) / 0.3)), camera=((-20, 0, 1.2), (-14, 0, 1.12))),
    "scorpion": dict(who="scorpion", seconds=1.5, dusk=1, lift=0.045, shut=[], head=lambda t: (-7 + 3 * t, 4), eyes=lambda t: (3, -3), camera=((-18, 1, 0.98), (-14, 1, 0.9))),
    "regent": dict(who="iron_regent", seconds=1.5, dusk=-1, shut=[], head=lambda t: (8 - 3 * t, -3 + 1.5 * t), eyes=lambda t: (-2, 0), camera=((22, -2, 1.28), (18, -2, 1.16))),
}
CLOSING = "expression/units/caucasian/eye-{}-closure"


def lamp(kind, where, energy, color, size):
    made = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", kind))
    made.data.energy, made.data.color = energy, color
    setattr(made.data, "size" if kind == "AREA" else "shadow_soft_size", size)
    made.location = where
    made.rotation_euler = (Vector((0, 0, 1.6)) - made.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(made)
    return made


def lights(act, size, samples):
    """Empties the studio and sets up the night, or the dusk."""
    look.studio(size, samples)
    scene = bpy.context.scene
    for ob in [o for o in bpy.data.objects if o.type == "LIGHT" or o.name == "floor"]:
        bpy.data.objects.remove(ob)
    scene.render.use_persistent_data = True
    sky = scene.world.node_tree.nodes["Background"]
    scene.view_settings.exposure = 0.3
    rng = np.random.default_rng(4)
    if act.get("dusk"):
        # The last light lies on the horizon behind them, so low that only the height above it changes the color.
        nodes, link = scene.world.node_tree.nodes, scene.world.node_tree.links.new
        place, split, ramp = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeValToRGB")
        reach = nodes.new("ShaderNodeMapRange")
        reach.inputs["From Min"].default_value, reach.inputs["From Max"].default_value = -0.12, 0.2
        stops = ramp.color_ramp.elements
        stops[0].color, stops[1].color = (0.016, 0.008, 0.010, 1), (0.05, 0.022, 0.05, 1)
        for at, color in ((0.3, (0.03, 0.012, 0.012, 1)), (0.41, (0.85, 0.25, 0.04, 1)), (0.6, (0.28, 0.07, 0.035, 1))):
            stops.new(at).color = color
        link(place.outputs["Generated"], split.inputs[0])
        link(split.outputs["Z"], reach.inputs["Value"])
        link(reach.outputs[0], ramp.inputs[0])
        link(ramp.outputs[0], sky.inputs[0])
        sky.inputs[1].default_value = 0.6
        side = act["dusk"]
        lamp("AREA", (side * 2.4, 2.2, 2.2), 330, (1, 0.5, 0.22), 0.7)
        lamp("AREA", (-side * 2.6, 1.8, 2.2), 110, (1, 0.45, 0.25), 0.7)
        lamp("AREA", (side * 2.3, -1.9, 1.8), 130, (1, 0.66, 0.42), 0.6)
        return None
    sky.inputs[0].default_value = (0.010, 0.018, 0.045, 1)
    lamp("AREA", (1.6, 2.2, 3.2), act["moon"], (0.45, 0.6, 1), 0.8)
    # The fires of the others, far behind and out of focus.
    glow = bpy.data.materials.new("far fire")
    glow.use_nodes = True
    shader = glow.node_tree.nodes["Principled BSDF"]
    shader.inputs["Emission Color"].default_value = (1, 0.36, 0.08, 1)
    shader.inputs["Emission Strength"].default_value = 9
    for _ in range(64):
        around, far = math.radians(rng.uniform(-50, 50)), rng.uniform(13, 26)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=rng.uniform(0.02, 0.05), segments=8, ring_count=6, location=(far * math.sin(around), far * math.cos(around), rng.uniform(0.7, 1.9)))
        bpy.context.object.data.materials.append(glow)
    return lamp("POINT", act["flame"][0], 1, (1, 0.45, 0.14), 0.05)


def lids(body, lashes):
    """Shape keys that close the eyes, for the skin and for the lashes, which the mesh of the body does not hold."""
    targets, before = people.service("TargetService"), people.coordinates(body.data)
    root = Path(importlib.import_module(people.ADDON).__file__).parent / "data/targets"
    keys = []
    for side in ("left", "right"):
        targets.load_target(body, str(root / f"{CLOSING.format(side)}.target.gz"), weight=0, name=f"shut-{side}")
        key = body.data.shape_keys.key_blocks[f"shut-{side}"]
        at = np.empty(len(key.data) * 3)
        key.data.foreach_get("co", at)
        move = at.reshape(-1, 3) - before
        lash = people.coordinates(lashes.data)
        moved = np.linalg.norm(move, axis=1) > 1e-5
        near = np.array([np.argmin(((before[moved] - p) ** 2).sum(1)) for p in lash])
        close = np.sqrt(((before[moved][near] - lash) ** 2).sum(1)) < 0.014
        if not lashes.data.shape_keys:
            lashes.shape_key_add(name="Basis", from_mix=False)
        other = lashes.shape_key_add(name=f"shut-{side}", from_mix=False)
        other.data.foreach_set("co", (lash + move[moved][near] * close[:, None]).ravel())
        keys += [key, other]
    return keys


class Eyes:
    """Turns both balls in their sockets."""

    def __init__(self, balls):
        self.mesh, self.rest = balls.data, people.coordinates(balls.data)
        self.sides = [self.rest[:, 0] > 0, self.rest[:, 0] <= 0]
        self.middles = []
        for side in self.sides:
            part = self.rest[side]
            self.middles.append((part.min(0) + part.max(0)) / 2)

    def turn(self, across, up):
        a, b = math.radians(across), math.radians(up)
        around = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]) @ np.array([[1, 0, 0], [0, math.cos(b), math.sin(b)], [0, -math.sin(b), math.cos(b)]])
        out = self.rest.copy()
        for side, middle in zip(self.sides, self.middles):
            out[side] = (self.rest[side] - middle) @ around.T + middle
        people.set_coordinates(self.mesh, out)


def dressed(who, folder):
    saved = folder / f"{who}.blend"
    if saved.exists():
        bpy.ops.wm.open_mainfile(filepath=str(saved))
        return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if who in rulers.RULERS:
        frame, _ = getattr(rulers, who)(roster.Wardrobe(), rulers.riches())
        rulers.faces.groom(frame.body)
        pose.strike(frame.rig, roster.EMPTY)
    else:
        frame, _, _ = roster.build(who)
    frame.body.modifiers.new("skin only", "MASK").vertex_group = "body"
    frame.body["face"] = True
    folder.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(saved))


def main():
    options = argparse.ArgumentParser()
    options.add_argument("act", choices=ACTS)
    options.add_argument("folder", type=Path)
    options.add_argument("--size", default="1536x643")
    options.add_argument("--samples", type=int, default=24)
    options.add_argument("--rate", type=int, default=12)
    options.add_argument("--from", dest="first", type=float, default=0)
    options.add_argument("--to", type=float)
    options.add_argument("--step", type=int, default=1)
    args = options.parse_args()
    act = ACTS[args.act]
    args.folder.mkdir(parents=True, exist_ok=True)
    dressed(act["who"], args.folder.parent / "people")
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE" and "upperarm_l" in o.data.bones)
    body = next(o for o in bpy.data.objects if o.get("face"))
    part = lambda kind: bpy.data.objects[f"{body.name}.{kind}"]
    shut, eyes = lids(body, part("eyelashes")), Eyes(part("eyes"))
    flame = lights(act, tuple(map(int, args.size.split("x"))), args.samples)
    lens = bpy.data.cameras.new("camera")
    bpy.context.scene.camera = bpy.data.objects.new("camera", lens)
    bpy.context.scene.collection.objects.link(bpy.context.scene.camera)
    lens.dof.use_dof, lens.dof.aperture_fstop = True, 2.4
    head = rig.pose.bones["head"]
    rest = head.matrix_basis.copy()
    bpy.context.view_layer.update()
    upright = rig.matrix_world @ head.head
    for index in range(round(args.first * args.rate), round((args.to or act["seconds"]) * args.rate), args.step):
        t = index / args.rate
        if flame:
            flame.data.energy = act["flame"][1](t)
            flame.location = Vector(act["flame"][0]) + Vector((0.02 * math.sin(t * 9), 0, 0.02 * math.sin(t * 11 + 1)))
        across, up = act["head"](t)
        head.matrix_basis = rest
        bpy.context.view_layer.update()
        # Breath moves the head a little, and nobody holds it quite still.
        pose.turn(rig, "head", (0, 0, 1), across + 0.5 * math.sin(t * 0.9 + 1))
        bpy.context.view_layer.update()
        pose.turn(rig, "head", (1, 0, 0), -up + 0.7 * math.sin(t * 1.9))
        eyes.turn(*act["eyes"](t))
        closed = max([math.exp(-((t - at) / 0.075) ** 2) for at in act["shut"]], default=0)
        for key in shut:
            key.value = closed
        a, b = act["camera"]
        s = t / act["seconds"]
        turn, pitch, far = (p + (q - p) * s for p, q in zip(a, b))
        at = upright + Vector((0, 0, act.get("lift", -0.008)))
        lens.dof.focus_distance = far - 0.085
        look.shoot(args.folder / f"{index:05}.png", at, far, turn=turn, pitch=pitch, lens=85)


main()
