"""Bodies: anatomy from MakeHuman's base mesh (CC0), shaped per character, with skin, eyes and hair."""
import importlib
from pathlib import Path

import bpy
import numpy as np

import face as faces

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


def person(name, male=1.0, age=0.5, muscle=0.65, weight=0.5, height=0.55, african=0.2, asian=0.0, face="falcon", mood="calm", skin=("middleage", 0.35), brow=3, hair=0.02, grey=0.02, color=(0.016, 0.011, 0.008), scalp=False, kohl=0.0):
    """Returns (body, rig). `skin` mixes MakeHuman's light and dark skin of an age group, `hair` is the length of the
    beard in metres, `grey` the share of grey hairs, and `scalp` shows more than temples and nape."""
    HumanService, TargetService = service("HumanService"), service("TargetService")
    macro = TargetService.get_default_macro_info_dict()
    macro.update(gender=male, age=age, muscle=muscle, weight=weight, height=height, race={"asian": asian, "african": african, "caucasian": 1 - asian - african})
    body = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, macro_detail_dict=macro)
    body.name = name
    root = Path(importlib.import_module(ADDON).__file__).parent / "data/targets"
    for target, amount in faces.features(name, face, mood).items():
        TargetService.load_target(body, str(root / f"{target}.target.gz"), weight=amount, name=target.split("/")[-1])
    rig = HumanService.add_builtin_rig(body, "game_engine")
    rig.name = f"{name}.rig"
    extras = {"eyes": "high-poly", "eyebrows": f"eyebrow{brow:03}", "eyelashes": "eyelashes01"}
    for kind, asset in extras.items():
        made = HumanService.add_mhclo_asset(str(HUMAN / kind / asset / f"{asset}.mhclo"), body, asset_type=kind.capitalize(), subdiv_levels=0, material_type="MAKESKIN")
        made.name = f"{name}.{kind}"
        made.data.materials.clear()
        made.data.materials.append(eye_material() if kind == "eyes" else hair_cards(next((HUMAN / kind / asset).glob("*.png"))))
        apply_all_but_armature(made)
        extras[kind] = made
    apply_all_but_armature(body)
    marks, rng = faces.Landmarks(body, extras["eyes"]), faces.dice(name + "hair")
    grown = faces.whiskers(marks, True)[0] * (1.0 if hair else 0.35) * (male > 0.5)
    faces.paint(body, marks, grown, kohl)
    body.data.materials.clear()
    pictures = [HUMAN / f"skins/{skin[0]}_{tone}_{'male' if male > 0.5 else 'female'}_diffuse.png" for tone in ("lightskinned", "darkskinned")]
    body.data.materials.append(faces.skin_material(name, pictures, skin[1], faces.relief(body, marks, np.clip((age - 0.45) / 0.35, 0, 1), 1.0 if male > 0.5 else 0.45, rng)))
    if hair:
        faces.beard(body, marks, hair, color, grey, rng)
    faces.brows(body, marks, extras["eyebrows"], color, grey * 0.5, rng, 1.0 if male > 0.5 else 0.6)
    faces.crop(body, marks, color, grey, rng, scalp)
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


def eye_material():
    material = bpy.data.materials.new("eye")
    tree, shader = nodes(material)
    picture = image(tree, HUMAN / "skins/brown_eye.png")
    # White is never quite white in an eye, least of all in dust and sun.
    tone, tint = tree.nodes.new("ShaderNodeHueSaturation"), tree.nodes.new("ShaderNodeMix")
    tone.inputs["Saturation"].default_value, tone.inputs["Value"].default_value = 0.85, 0.7
    tone.inputs["Hue"].default_value = 0.515
    tint.data_type, tint.blend_type = "RGBA", "MULTIPLY"
    tint.inputs[0].default_value, tint.inputs[7].default_value = 1, (0.92, 0.79, 0.63, 1)
    tree.links.new(picture.outputs[0], tone.inputs["Color"])
    tree.links.new(tone.outputs[0], tint.inputs[6])
    tree.links.new(tint.outputs[2], shader.inputs["Base Color"])
    # The outer shell of the eyeball is clear in front of the iris.
    tree.links.new(picture.outputs[1], shader.inputs["Alpha"])
    shader.inputs["Roughness"].default_value, shader.inputs["Specular IOR Level"].default_value = 0.14, 0.25
    return material


def hair_cards(path):
    material = bpy.data.materials.new("hair")
    tree, shader = nodes(material)
    picture = image(tree, path)
    shader.inputs["Base Color"].default_value = (0.012, 0.008, 0.006, 1)
    shader.inputs["Roughness"].default_value = 0.6
    tree.links.new(picture.outputs[1], shader.inputs["Alpha"])
    return material
