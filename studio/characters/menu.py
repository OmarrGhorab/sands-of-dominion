"""The view behind the menus: a fortress of the game's own buildings in the last light, and a caravan on its way there.
Usage: python menu.py <out.webp> [--width 2560] [--samples 64]

The left side stays empty sand and sky, because the title and the buttons stand on it. In Arabic the picture is mirrored,
so nothing in it may be written."""
import argparse
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import interpolate_bezier
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import fabric
from buildings import CORES, MODELS, TILE, dress, part, unwrap
from cloth import finish
from headgear import mesh_object
from orders import figure
from things import block

EYE, AIM, LENS = Vector((-44, -66, 8.5)), Vector((-20, 0, 9.8)), 34
SUN_TURN, SUN_HEIGHT = -74, 9  # Degrees from straight ahead of the gate: low over the dunes on the left.


def waves(x, y, seed, octaves=5):
    """Smooth hills between -1 and 1: sums of sines that run in every direction."""
    rng, total, size = np.random.default_rng(seed), np.zeros_like(x), 0
    for k in range(octaves):
        for _ in range(4):
            turn, shift, way = rng.uniform(0, 2 * math.pi, 3)
            total += np.sin((x * math.cos(way) + y * math.sin(way)) * 1.9 ** k + shift + turn) * 0.5 ** k
        size += 2.2 * 0.5 ** k
    return total / size


def height(x, y):
    """Dunes everywhere, but for the plateau the fortress stands on."""
    dunes = 1.7 * (1 - np.abs(waves(x / 26, y / 15, 3, 3))) ** 2 + 0.25 * waves(x / 6, y / 4, 5, 3)
    far = np.clip((y - 60) / 260, 0, 1)
    ridge = 30 * far * (0.55 + 0.45 * waves(x / 130, y / 90, 8, 5))
    flat = np.clip(1 - np.maximum(np.abs(x - 4) - 30, np.abs(y - 20) - 24) / 14, 0, 1)
    flat = flat * flat * (3 - 2 * flat)
    return (dunes - 1.6) * (1 - flat) + 1.2 * flat + ridge


def ground():
    """A net that is fine before the camera and coarse at the horizon."""
    rows, columns = 620, 720
    near = np.linspace(0, 1, rows)
    y = EYE.y + 4 + 900 * near ** 3.2
    across = np.linspace(-1, 1, columns)
    x = EYE.x + across[None] * (26 + (y[:, None] - EYE.y) * 0.95)
    y = np.broadcast_to(y[:, None], x.shape)
    verts = np.stack([x, y, height(x, y)], -1).reshape(-1, 3)
    i = (np.arange(rows - 1)[:, None] * columns + np.arange(columns - 1)).ravel()
    m = fabric.Mix("sand")
    wind = m.node("ShaderNodeTexWave", Vector=m.node("ShaderNodeMapping", Vector=m.place(), Rotation=(0, 0, 0.9)).outputs[0], Scale=1.5, Distortion=5.0, Detail=3.0, Detail_Scale=0.6)
    tone = m.blend(m.ramp(m.noise(0.09, 6), 0.35, 0.7), (0.55, 0.36, 0.19), (0.42, 0.25, 0.12))
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(7, 8, rough=0.75), 0.55, 0.75), 0.35), tone, (0.24, 0.13, 0.055))
    tone = m.blend(m.ramp(m.node("ShaderNodeCameraData").outputs["View Distance"], 90, 700), tone, (0.8, 0.45, 0.27))  # Haze.
    sand = m.done(tone, 0.95, 0.0, m.bump(wind.outputs[1], 0.35, 0.06, m.bump(m.noise(2.2, 10, rough=0.7), 0.6, 0.12)))
    ob = finish(mesh_object("ground", [], []), sand, 0)
    ob.data.from_pydata(verts.tolist(), [], np.stack([i, i + 1, i + columns + 1, i + columns], 1).tolist())
    ob.data.shade_smooth()


STOCK = {}


def stand(name, x, y, turn=0.0, z=None, scale=1.0):
    """A model of the world on the ground. Every kind is loaded once and shown many times."""
    if name not in STOCK:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
        made = [ob for ob in set(bpy.data.objects) - before if ob.type == "MESH"]
        rng = np.random.default_rng(len(STOCK))
        for ob in made:
            part(ob, rng)
            unwrap(ob)
        STOCK[name] = [(ob.data, ob.matrix_world.copy()) for ob in made]
        for ob in set(bpy.data.objects) - before:
            bpy.data.objects.remove(ob)
    low = float(height(np.array(float(x)), np.array(float(y)))) if z is None else z
    place = Matrix.Translation((x, y, low)) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ Matrix.Scale(scale, 4)
    for data, own in STOCK[name]:
        ob = bpy.data.objects.new(name, data)
        ob.matrix_world = place @ own
        bpy.context.scene.collection.objects.link(ob)


def wall(begin, count, along=(1, 0)):
    """A run of wall with its parapets on both long sides."""
    for k in range(count):
        x, y = begin[0] + along[0] * TILE * k, begin[1] + along[1] * TILE * k
        stand("sandstone_wall", x, y, z=1.2)
        for side in ((90, -90) if along[0] else (0, 180)):
            stand("sandstone_wall_edge", x, y, side, z=1.2)
    size = (count * TILE, TILE - 0.06, 3) if along[0] else (TILE - 0.06, count * TILE, 3)
    middle = (begin[0] + along[0] * TILE * (count - 1) / 2, begin[1] + along[1] * TILE * (count - 1) / 2, 1.2)
    unwrap(block("core", size, middle, bpy.data.materials.new(CORES["sandstone_wall"])))


def fortress():
    stand("gatehouse", 0, 0, 0)
    for s in (-1, 1):
        wall((s * 4, 0), 8, (s, 0))
        stand("round_tower", s * 22, 0)
        wall((s * 22, 4), 12, (0, 1))
        stand("square_tower", s * 22, 30)
    wall((-20, 30), 21)
    stand("keep", 3, 17)
    stand("great_tower", -11, 20)
    stand("mosque", 14.5, 12)
    stand("treasury", -14, 9)
    for x, y, turn in ((-6.5, 8, 0), (9, 6.5, 90), (-17, 15, 180), (17, 21, 0), (-3, 26, 0), (10, 25, 90)):
        stand("house", x, y, turn)
    # Outside the walls: whoever came too late for a place within.
    for name, x, y, turn in (("trading_post", 12, -11, 20), ("market_stall", 6.5, -9, -10), ("market_stall", 17.5, -7, 30), ("well", -1, -25, 0),
                             ("house", 22, -12, -30), ("windmill", 40, 10, 20), ("watchtower", -34, 8, 0)):
        stand(name, x, y, turn)
    for name, x, y, turn, size in (
        ("palm_a", -5, -29, 10, 1.25), ("palm_b", -2, -28, 90, 1.1), ("palm_c", -7.5, -26, 200, 1.0), ("palm_a", 3, -22, 250, 1.3), ("bush_a", -4, -27, 0, 1.3), ("bush_b", 1, -24, 40, 1.4), ("bush_a", -8.5, -28, 80, 1.2),
        ("palm_a", -26, -2, 70, 1.15), ("palm_c", -31, 1, 300, 1.2), ("palm_b", -38, -2, 20, 0.95), ("bush_b", -32, -1, 0, 1.2), ("palm_b", 27, 2, 20, 1.2),
        ("rock_a", -33, -40, 30, 0.8), ("rock_b", -24, -14, 0, 1.0), ("rock_c", -12, -12, 60, 1.0),
    ):
        stand(name, x, y, turn, scale=size)


def caravan():
    """Camels with their drivers, up the track to the gate, and riders who ride ahead."""
    track = interpolate_bezier(*(Vector(at) for at in ((-15, -37), (-37, -31), (-20, -18), (0, -5))), 40)
    def walker(name, t, clip, moment, aside=0.0):
        k = int(t * 38)
        at, way = track[k], (track[k + 1] - track[k]).normalized()
        x, y = at.x - way.y * aside, at.y + way.x * aside
        ob = bpy.data.objects.new(name, figure(name, clip, moment))
        ob.matrix_world = Matrix.Translation((x, y, float(height(np.array(x), np.array(y))))) @ Matrix.Rotation(math.atan2(way.x, -way.y), 4, "Z")
        bpy.context.scene.collection.objects.link(ob)
    for k, t in enumerate((0.04, 0.17, 0.31, 0.6)):
        walker("caravan", t, "walk", 0.13 + 0.29 * k % 1)
    walker("light_cavalry", 0.8, "walk", 0.3, 1.1)
    walker("lancer", 0.84, "walk", 0.7, -0.9)
    for t, aside, moment in ((0.12, -1.7, 0.2), (0.4, -1.6, 0.6), (0.66, 2.0, 0.4)):
        walker("villager" if aside > 0 else "villager_b", t, "walk", moment, aside)


def evening():
    """A sky from gold at the horizon to violet overhead, with thin clouds lit from below, and the last sun."""
    scene = bpy.context.scene
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree

    def node(kind, output=0, **inputs):
        made = tree.nodes.new(kind)
        for name, value in inputs.items():
            if isinstance(value, bpy.types.NodeSocket):
                tree.links.new(value, made.inputs[name])
            else:
                made.inputs[name].default_value = value
        return made.outputs[output]

    def ramp(value, stops):
        made = tree.nodes.new("ShaderNodeValToRGB")
        tree.links.new(value, made.inputs[0])
        while len(made.color_ramp.elements) < len(stops):
            made.color_ramp.elements.new(0.5)
        for element, (at, color) in zip(made.color_ramp.elements, stops):
            element.position, element.color = at, (*color, 1)
        return made.outputs[0]

    way = node("ShaderNodeTexCoord")
    sky = ramp(node("ShaderNodeSeparateXYZ", 2, Vector=way), [(0.0, (1.0, 0.6, 0.26)), (0.06, (0.95, 0.4, 0.17)), (0.16, (0.46, 0.22, 0.22)), (0.3, (0.13, 0.12, 0.22)), (0.7, (0.04, 0.06, 0.16))])
    flat = node("ShaderNodeMapping", Vector=way, Scale=(1.2, 1.2, 9.0))
    cloud = ramp(node("ShaderNodeTexNoise", Vector=flat, Scale=2.3, Detail=9.0, Roughness=0.58, Distortion=0.4), [(0.5, (0, 0, 0)), (0.72, (0.6, 0.6, 0.6))])
    back = tree.nodes["Background"]
    tree.links.new(node("ShaderNodeMixRGB", Fac=cloud, Color1=sky, Color2=(1.0, 0.42, 0.2, 1)), back.inputs[0])
    back.inputs[1].default_value = 1.0
    a, e = math.radians(SUN_TURN), math.radians(SUN_HEIGHT)
    there = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.color, sun.data.angle = 9.0, (1, 0.56, 0.26), 0.012
    sun.rotation_euler = there.to_track_quat("Z", "Y").to_euler()
    scene.collection.objects.link(sun)


def shoot(path, width, samples):
    scene = bpy.context.scene
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location, camera.data.lens, camera.data.clip_end = EYE, LENS, 3000
    camera.rotation_euler = (AIM - EYE).to_track_quat("-Z", "Y").to_euler()
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_denoising = samples, True
    scene.render.resolution_x, scene.render.resolution_y = width, width * 9 // 16
    scene.view_settings.view_transform, scene.view_settings.look = "AgX", "AgX - Medium High Contrast"
    large = path.with_suffix(".png")
    scene.render.filepath = str(large)
    bpy.ops.render.render(write_still=True)
    Image.open(large).convert("RGB").save(path, quality=82, method=6)
    large.unlink()


if __name__ == "__main__":
    options = argparse.ArgumentParser()
    options.add_argument("out", type=Path)
    options.add_argument("--width", type=int, default=2560)
    options.add_argument("--samples", type=int, default=64)
    args = options.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fortress()
    dress(0.42)
    ground()
    caravan()
    evening()
    shoot(args.out, args.width, args.samples)
