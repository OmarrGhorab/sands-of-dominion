"""Studio pictures of characters."""
import math

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

import fire


def studio(size, samples=48, floor=(0.16, 0.125, 0.085)):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.27, 0.23, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    for name, where, energy, color, width in (("sun", (-3, -4, 5), 480, (1, 0.86, 0.68), 1.2), ("rim", (3.5, 3, 4), 520, (1, 0.8, 0.6), 1), ("fill", (4, -4, 1.5), 90, (0.7, 0.82, 1), 4)):
        light = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
        light.data.energy, light.data.color, light.data.size = energy, color, width
        light.location = where
        light.rotation_euler = (Vector((0, 0, 1)) - light.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(light)
    # Floor and wall in one sweep, without a horizon.
    arc = [(-40, 0)] + [(6 + 5 * math.sin(a), 5 - 5 * math.cos(a)) for a in [i * math.pi / 24 for i in range(13)]] + [(11, 40)]
    mesh = bpy.data.meshes.new("floor")
    mesh.from_pydata([(x, y, z) for y, z in arc for x in (-60, 60)], [], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(arc) - 1)])
    ground = bpy.data.objects.new("floor", mesh)
    scene.collection.objects.link(ground)
    for p in mesh.polygons:
        p.use_smooth = True
    ground.name = "floor"
    material = bpy.data.materials.new("floor")
    material.use_nodes = True
    material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*floor, 1)
    material.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    ground.data.materials.append(material)


def shown():
    """Everything that will be in the picture, posed, without floor and lights."""
    graph = bpy.context.evaluated_depsgraph_get()
    return [ob.evaluated_get(graph) for ob in bpy.data.objects if ob.type == "MESH" and not ob.hide_render and ob.name != "floor"]


def kindle():
    """Lamps where wicks burn. The flames themselves are drawn into the finished pictures, by `shoot`."""
    graph = bpy.context.evaluated_depsgraph_get()
    for ob in [o for o in bpy.data.objects if o.name.startswith("wick")]:
        posed = ob.evaluated_get(graph)
        at = posed.matrix_world @ (sum((v.co for v in posed.data.vertices), Vector()) / len(posed.data.vertices))
        lamp = bpy.data.objects.new("fire", bpy.data.lights.new("fire", "POINT"))
        lamp.data.energy, lamp.data.color, lamp.data.shadow_soft_size = 20, (1, 0.42, 0.12), 0.05
        lamp.location = at + Vector((0, 0, 0.12))
        lamp["wick"] = at
        bpy.context.scene.collection.objects.link(lamp)


def shoot(path, at, distance, turn=-25.0, pitch=8.0, lens=70, moment=20):
    scene = bpy.context.scene
    camera = scene.camera
    if not camera:
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        scene.collection.objects.link(camera)
        scene.camera = camera
    camera.data.lens = lens
    t, p = math.radians(turn), math.radians(pitch)
    target = Vector(at)
    camera.location = target + Vector((math.sin(t) * math.cos(p), -math.cos(t) * math.cos(p), math.sin(p))) * distance
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    wide, high = scene.render.resolution_x, scene.render.resolution_y
    for lamp in [o for o in bpy.data.objects if "wick" in o]:
        where = world_to_camera_view(scene, camera, Vector(lamp["wick"]))
        metre = lens / camera.data.sensor_width * max(wide, high) / where.z
        fire.over(path, (where.x * wide, (1 - where.y) * high), metre, moment)
