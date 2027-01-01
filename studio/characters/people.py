"""Bodies: anatomy from MakeHuman's base mesh (CC0), shaped per character, with skin, eyes, brows and beard."""
import importlib
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).parent
HUMAN = HERE / "human"
ADDON = "bl_ext.user_default.mpfb"


def service(name):
    if ADDON not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module=ADDON)
    module = importlib.import_module(f"{ADDON}.services.{name.lower()}")
    return getattr(module, name)


def coordinates(mesh):
    out = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", out)
    return out.reshape(-1, 3)


def set_coordinates(mesh, co):
    mesh.vertices.foreach_set("co", co.ravel())
    mesh.update()


def group_weights(ob, *names):
    """Weight of every vertex in these groups together."""
    out = np.zeros(len(ob.data.vertices))
    wanted = {ob.vertex_groups[n].index for n in names if n in ob.vertex_groups}
    for v in ob.data.vertices:
        for g in v.groups:
            if g.group in wanted:
                out[v.index] += g.weight
    return out


def active(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


# A face is a set of MakeHuman's own shape targets.
FACES = {
    "falcon": {"nose/nose-hump-incr": 0.7, "nose/nose-scale-depth-incr": 0.45, "cheek/l-cheek-bones-incr": 0.6, "cheek/r-cheek-bones-incr": 0.6, "head/head-oval": 0.5, "chin/chin-prominent-incr": 0.3},
    "broad": {"head/head-square": 0.7, "nose/nose-width3-incr": 0.35, "chin/chin-width-incr": 0.5, "chin/chin-bones-incr": 0.5, "neck/neck-scale-horiz-incr": 0.3},
    "lean": {"head/head-rectangular": 0.5, "cheek/l-cheek-volume-decr": 0.7, "cheek/r-cheek-volume-decr": 0.7, "nose/nose-hump-incr": 0.4, "nose/nose-scale-vert-incr": 0.3},
    "round": {"head/head-round": 0.6, "head/head-fat-incr": 0.4, "nose/nose-volume-incr": 0.3},
    "long": {"head/head-oval": 0.6, "head/head-scale-vert-incr": 0.3, "nose/nose-scale-vert-incr": 0.5, "chin/chin-height-incr": 0.3},
    "soft": {"head/head-oval": 0.7, "mouth/mouth-upperlip-volume-incr": 0.3, "mouth/mouth-lowerlip-volume-incr": 0.3},
}


def person(name, male=1.0, age=0.5, muscle=0.65, weight=0.5, height=0.55, african=0.2, asian=0.12, face="falcon", skin=("middleage", 0.35), brow=3):
    """Returns (body, rig). `skin` mixes MakeHuman's light and dark skin of an age group."""
    HumanService, TargetService = service("HumanService"), service("TargetService")
    macro = TargetService.get_default_macro_info_dict()
    macro.update(gender=male, age=age, muscle=muscle, weight=weight, height=height, race={"asian": asian, "african": african, "caucasian": 1 - asian - african})
    body = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, macro_detail_dict=macro)
    body.name = name
    root = Path(importlib.import_module(ADDON).__file__).parent / "data/targets"
    for target, amount in FACES[face].items():
        TargetService.load_target(body, str(root / f"{target}.target.gz"), weight=amount, name=target.split("/")[1])
    rig = HumanService.add_builtin_rig(body, "game_engine")
    rig.name = f"{name}.rig"
    sex = "male" if male > 0.5 else "female"
    extras = {"eyes": "high-poly", "eyebrows": f"eyebrow{brow:03}", "eyelashes": "eyelashes01"}
    for kind, asset in extras.items():
        made = HumanService.add_mhclo_asset(str(HUMAN / kind / asset / f"{asset}.mhclo"), body, asset_type=kind.capitalize(), subdiv_levels=0, material_type="MAKESKIN")
        made.name = f"{name}.{kind}"
        made.data.materials.clear()
        made.data.materials.append(eye_material() if kind == "eyes" else hair_cards(next((HUMAN / kind / asset).glob("*.png"))))
        apply_all_but_armature(made)
    apply_all_but_armature(body)
    body.data.materials.clear()
    body.data.materials.append(skin_material(name, sex, *skin))
    return body, rig


def apply_all_but_armature(ob):
    active(ob)
    if ob.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for m in list(ob.modifiers):
        if m.type != "ARMATURE":
            ob.modifiers.remove(m)


def nodes(material):
    material.use_nodes = True
    tree = material.node_tree
    return tree, tree.nodes["Principled BSDF"]


def image(tree, path, color=True):
    node = tree.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(str(path), check_existing=True)
    if not color:
        node.image.colorspace_settings.name = "Non-Color"
    return node


def skin_material(name, sex, age, dark):
    material = bpy.data.materials.new(f"{name}.skin")
    tree, shader = nodes(material)
    light, deep = (image(tree, HUMAN / f"skins/{age}_{tone}_{sex}_diffuse.png") for tone in ("lightskinned", "darkskinned"))
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[0].default_value = dark
    tree.links.new(light.outputs[0], mix.inputs[6])
    tree.links.new(deep.outputs[0], mix.inputs[7])
    tone = tree.nodes.new("ShaderNodeHueSaturation")
    tone.inputs["Value"].default_value, tone.inputs["Saturation"].default_value = 0.8, 1.0
    tree.links.new(mix.outputs[2], tone.inputs["Color"])
    tree.links.new(tone.outputs[0], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.5
    shader.inputs["Subsurface Weight"].default_value = 0.12
    shader.inputs["Subsurface Radius"].default_value = (0.012, 0.005, 0.003)
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.003
    tree.links.new(mix.outputs[2], bump.inputs["Height"])
    pores = tree.nodes.new("ShaderNodeTexNoise")
    pores.inputs["Scale"].default_value, pores.inputs["Detail"].default_value = 700, 3
    fine = tree.nodes.new("ShaderNodeBump")
    fine.inputs["Strength"].default_value, fine.inputs["Distance"].default_value = 0.18, 0.0006
    tree.links.new(pores.outputs[0], fine.inputs["Height"])
    tree.links.new(bump.outputs[0], fine.inputs["Normal"])
    tree.links.new(fine.outputs[0], shader.inputs["Normal"])
    return material


def eye_material():
    material = bpy.data.materials.new("eye")
    tree, shader = nodes(material)
    picture = image(tree, HUMAN / "skins/brown_eye.png")
    tree.links.new(picture.outputs[0], shader.inputs["Base Color"])
    # The outer shell of the eyeball is clear in front of the iris.
    tree.links.new(picture.outputs[1], shader.inputs["Alpha"])
    shader.inputs["Roughness"].default_value = 0.12
    return material


def hair_material(color=(0.016, 0.011, 0.008), grey=0.02):
    material = bpy.data.materials.new("strands")
    tree, shader = nodes(material)
    # No two hairs alike, and some of them grey.
    info = tree.nodes.new("ShaderNodeHairInfo")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].color = (*color, 1)
    for at, tone in ((0.4, [c * 1.9 + 0.004 for c in color]), (0.75, [color[0] * 3 + 0.01, color[1] * 2.2 + 0.006, color[2] * 1.6 + 0.003]), (1 - grey, (0.32, 0.3, 0.28))):
        ramp.color_ramp.elements.new(min(at, 1.0)).color = (*tone, 1)
    ramp.color_ramp.elements.remove(ramp.color_ramp.elements[-1])
    tree.links.new(info.outputs["Random"], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.5
    return material


def beard(body, length=0.02, count=30000, color=(0.016, 0.011, 0.008), seed=1, moustache=True, grey=0.02):
    """Strands on jaw, chin and upper lip, as hair curves. They follow the head bone."""
    rng = np.random.default_rng(seed)
    co = coordinates(body.data)
    normal = np.array([v.normal for v in body.data.vertices])
    lips = group_weights(body, "lips") > 0.5
    skin = (group_weights(body, "body") > 0.5) & (group_weights(body, "ears") < 0.5)
    low, high = co[lips].min(0), co[lips].max(0)
    mouth = (low + high) / 2
    wide = (high[0] - low[0]) / 2
    face = mouth[1] - 0.005  # Most forward is most negative.
    x, y, z = np.abs(co[:, 0]), co[:, 1] - face, co[:, 2] - mouth[2]
    step = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
    # The upper edge runs from beside the mouth up to the sideburn; the lower edge follows the jaw.
    edge = -0.012 + step(0.03, 0.1, y) * 0.085
    jaw = step(0.008, -0.004, z - edge) * step(-0.07, -0.045, z + y * 0.15) * step(0.118, 0.095, y)
    chin = step(-0.006, -0.012, z) * step(-0.085, -0.06, z) * step(wide * 2.2, wide * 1.6, x) * step(0.06, 0.04, y)
    # Joins the moustache to the beard beside the mouth.
    corner = step(wide * 1.0, wide * 1.15, x) * step(wide * 2, wide * 1.6, x) * step(0.016, 0.006, z) * step(-0.05, -0.02, z) * step(0.05, 0.03, y)
    lip = step(0.004, 0.008, z) * step(0.021, 0.014, z + x * 0.25) * step(wide * 1.35, wide * 1.05, x) * step(0.03, 0.02, y) * moustache
    grows = np.maximum.reduce([jaw, chin, lip, corner]) * skin * ~lips
    mesh = body.data
    mesh.calc_loop_triangles()
    tris = np.array([t.vertices for t in mesh.loop_triangles])
    weight = grows[tris].mean(1)
    a, b, c = co[tris[:, 0]], co[tris[:, 1]], co[tris[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) * weight
    pick = rng.choice(len(tris), count, p=area / area.sum())
    u, v = rng.random((2, count))
    u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
    w = 1 - u - v
    blend = lambda q: q[tris[pick, 0]] * w[:, None] + q[tris[pick, 1]] * u[:, None] + q[tris[pick, 2]] * v[:, None]
    root, out = blend(co), blend(normal)
    dense = blend(np.repeat(grows[:, None], 3, 1))[:, 0]
    is_lip = blend(np.repeat(lip[:, None], 3, 1))[:, 0] > 0.4
    down = np.stack([np.sign(root[:, 0]) * is_lip * 1.4, np.full(count, -0.25), np.full(count, -1.0)], 1)
    out = out * 0.55 + down * 0.7 + rng.normal(0, 0.2, (count, 3))
    out /= np.linalg.norm(out, axis=1)[:, None]
    long = length * (0.35 + 0.65 * rng.random(count)) * (0.3 + 0.7 * dense) * np.where(is_lip, 0.55, 1)
    points = np.stack([root - out * 0.001, root + out * (long * 0.5)[:, None], root + out * long[:, None] + down * (long * 0.3)[:, None]], 1)
    curves = bpy.data.hair_curves.new(f"{body.name}.beard")
    curves.add_curves([3] * count)
    curves.points.foreach_set("position", points.ravel().astype(np.float32))
    curves.points.foreach_set("radius", np.tile([0.00024, 0.0002, 0.00005], count).astype(np.float32))
    curves.materials.append(hair_material(color, grey))
    made = bpy.data.objects.new(f"{body.name}.beard", curves)
    bpy.context.scene.collection.objects.link(made)
    rig = body.find_armature()
    made.parent, made.parent_type, made.parent_bone = rig, "BONE", "head"
    bpy.context.view_layer.update()
    made.matrix_world = body.matrix_world
    return made


def hair_cards(path):
    material = bpy.data.materials.new("hair")
    tree, shader = nodes(material)
    picture = image(tree, path)
    shader.inputs["Base Color"].default_value = (0.012, 0.008, 0.006, 1)
    shader.inputs["Roughness"].default_value = 0.6
    tree.links.new(picture.outputs[1], shader.inputs["Alpha"])
    return material
