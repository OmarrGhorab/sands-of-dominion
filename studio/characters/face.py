"""Faces: features, expression, skin that has seen the sun, brows, beards and short hair."""
import zlib

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.spatial import cKDTree

# A face is a set of MakeHuman's own shape targets.
FACES = {
    "falcon": {"nose/nose-hump-incr": 0.7, "nose/nose-scale-depth-incr": 0.45, "cheek/l-cheek-bones-incr": 0.6, "cheek/r-cheek-bones-incr": 0.6, "head/head-oval": 0.5, "chin/chin-prominent-incr": 0.3},
    "broad": {"head/head-square": 0.7, "nose/nose-width3-incr": 0.35, "chin/chin-width-incr": 0.5, "chin/chin-bones-incr": 0.5, "neck/neck-scale-horiz-incr": 0.3},
    "lean": {"head/head-rectangular": 0.5, "cheek/l-cheek-volume-decr": 0.7, "cheek/r-cheek-volume-decr": 0.7, "nose/nose-hump-incr": 0.4, "nose/nose-scale-vert-incr": 0.3},
    "round": {"head/head-round": 0.6, "head/head-fat-incr": 0.4, "nose/nose-volume-incr": 0.3},
    "long": {"head/head-oval": 0.6, "head/head-scale-vert-incr": 0.3, "nose/nose-scale-vert-incr": 0.5, "chin/chin-height-incr": 0.3},
    "fair": {"head/head-oval": 0.9, "chin/chin-width-decr": 0.5, "chin/chin-bones-decr": 0.3, "cheek/l-cheek-bones-incr": 0.45, "cheek/r-cheek-bones-incr": 0.45, "nose/nose-volume-decr": 0.35, "nose/nose-scale-horiz-decr": 0.35, "mouth/mouth-upperlip-volume-incr": 0.55, "mouth/mouth-lowerlip-volume-incr": 0.6, "mouth/mouth-cupidsbow-incr": 0.4, "eyes/l-eye-scale-incr": 0.55, "eyes/r-eye-scale-incr": 0.55, "eyes/l-eye-height2-incr": 0.35, "eyes/r-eye-height2-incr": 0.35, "eyebrows/eyebrows-trans-up": 0.35, "neck/neck-scale-horiz-decr": 0.5, "neck/neck-scale-depth-decr": 0.3, "torso/measure-shoulder-dist-decr": 0.5},
    "soft": {"head/head-oval": 0.7, "mouth/mouth-upperlip-volume-incr": 0.3, "mouth/mouth-lowerlip-volume-incr": 0.3},
}
# What a face does. `*` stands for both sides, which never do quite the same.
MOODS = {
    "stern": {"eyebrows-*-down": 0.6, "eye-*-slit": 0.3, "mouth-compression": 0.35},
    "wary": {"eyebrows-*-down": 0.35, "eye-*-slit": 0.5, "mouth-retraction": 0.15},
    "tired": {"eyebrows-*-inner-up": 0.35, "eye-*-closure": 0.2, "mouth-depression": 0.25},
    "calm": {"eye-*-closure": 0.12, "mouth-corner-puller": 0.2},
    "grim": {"eyebrows-*-down": 0.85, "eye-*-slit": 0.35, "mouth-depression-retraction": 0.2, "mouth-compression": 0.3},
    "squint": {"eyebrows-*-down": 0.3, "eye-*-slit": 0.65, "mouth-upward-retraction": 0.12},
}
# What makes one of a family different from the others: less or more of each.
SPREAD = [
    ("nose/nose-scale-horiz-decr", "nose/nose-scale-horiz-incr"), ("nose/nose-point-down", "nose/nose-point-up"), ("nose/nose-width1-decr", "nose/nose-width1-incr"), ("nose/nose-base-down", "nose/nose-base-up"),
    ("chin/chin-width-decr", "chin/chin-width-incr"), ("chin/chin-height-decr", "chin/chin-height-incr"), ("chin/chin-prognathism-decr", "chin/chin-prognathism-incr"),
    ("mouth/mouth-scale-horiz-decr", "mouth/mouth-scale-horiz-incr"), ("mouth/mouth-trans-down", "mouth/mouth-trans-up"), ("mouth/mouth-lowerlip-volume-decr", "mouth/mouth-lowerlip-volume-incr"),
    ("head/head-scale-horiz-decr", "head/head-scale-horiz-incr"), ("forehead/forehead-temple-decr", "forehead/forehead-temple-incr"), ("forehead/forehead-trans-backward", "forehead/forehead-trans-forward"),
    ("eyebrows/eyebrows-trans-down", "eyebrows/eyebrows-trans-up"), ("eyebrows/eyebrows-angle-down", "eyebrows/eyebrows-angle-up"),
    ("cheek/*-cheek-bones-decr", "cheek/*-cheek-bones-incr"), ("cheek/*-cheek-volume-decr", "cheek/*-cheek-volume-incr"), ("eyes/*-eye-trans-in", "eyes/*-eye-trans-out"), ("eyes/*-eye-corner2-down", "eyes/*-eye-corner2-up"), ("ears/*-ear-wing-decr", "ears/*-ear-wing-incr"),
]
LOPSIDED = ["asym-brown-1", "asym-cheek-1", "asym-eye-1", "asym-eye-4", "asym-jaw-1", "asym-mouth-1", "asym-nose-1", "asym-nose-3", "asym-temple-1"]


def dice(name):
    return np.random.default_rng(zlib.crc32(name.encode()))


def features(name, face, mood):
    """Shape targets and how much of each: the family, what is this person's own, and the expression."""
    rng, out = dice(name), dict(FACES[face])
    def add(target, amount):
        sides = ("l", "r") if target.startswith(("cheek", "eyes", "ears")) else ("left", "right")
        for key in [target.replace("*", s) for s in sides] if "*" in target else [target]:
            out[key] = out.get(key, 0) + amount * (rng.uniform(0.75, 1.2) if "*" in target else 1)
    for less, more in SPREAD:
        by = float(np.clip(rng.normal(0, 0.3), -0.6, 0.6))
        add(more if by > 0 else less, abs(by))
    for target in rng.choice(LOPSIDED, 4, replace=False):
        add(f"asym/{target}-{rng.choice(['l', 'r'])}", rng.uniform(0.2, 0.5))
    # MakeHuman's eyes are large, and men who live in the sun don't open them wide.
    add("eyes/*-eye-scale-decr", 0.4)
    add("eyes/*-eye-height2-decr", 0.25)
    add("mouth/mouth-lowerlip-volume-decr", 0.35)
    add("mouth/mouth-upperlip-volume-decr", 0.2)
    for unit, amount in MOODS[mood].items():
        add(f"expression/units/caucasian/{unit}", amount)
    return out


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Landmarks:
    """Where eyes, mouth, nose and ears are, in metres. The face looks along -Y."""

    def __init__(self, body, eyes):
        from people import coordinates, group_weights
        self.co = coordinates(body.data)
        self.normal = np.array([v.normal for v in body.data.vertices])
        self.skin = group_weights(body, "body") > 0.5
        self.lips = group_weights(body, "lips") > 0.5
        self.ears = group_weights(body, "ears") > 0.5
        balls = coordinates(eyes.data)
        self.eye = {k: balls[balls[:, 0] * k > 0].mean(0) for k in (1, -1)}
        side = balls[balls[:, 0] > 0]
        self.ball = (side[:, 0].max() - side[:, 0].min()) / 2
        low, high = self.co[self.lips].min(0), self.co[self.lips].max(0)
        self.mouth, self.wide = (low + high) / 2, (high[0] - low[0]) / 2
        front = self.skin & (np.abs(self.co[:, 0]) < 0.01) & (self.co[:, 2] > self.mouth[2]) & (self.co[:, 2] < self.eye[1][2])
        self.nose = self.co[front][np.argmin(self.co[front][:, 1])]
        ear = self.co[self.ears & (self.co[:, 0] > 0)]
        self.ear = ear.mean(0)
        self.ear_low, self.ear_high, self.ear_back = ear[:, 2].min(), ear[:, 2].max(), ear[:, 1].max()
        body.data.calc_loop_triangles()
        self.tris = np.array([t.vertices for t in body.data.loop_triangles])
        kept = self.skin[self.tris].all(1)
        self.tree = BVHTree.FromPolygons([Vector(p) for p in self.co], [tuple(int(i) for i in t) for t in self.tris[kept]])

    def on_skin(self, p):
        return np.array(self.tree.find_nearest(Vector(p))[0])


def creases(marks, years, rng):
    """Every crease of the skin as points, with how deep and wide it is there. `years` from 0 to 1."""
    lines, nose, mouth = [], marks.nose, marks.mouth
    def line(points, deep, wide):
        points = np.array(points, float)
        t = np.linspace(0, 1, 60)
        knots = np.linspace(0, 1, len(points))
        path = np.stack([np.interp(t, knots, points[:, i]) for i in range(3)], 1)
        for _ in range(4):
            path[1:-1] = (path[:-2] + 2 * path[1:-1] + path[2:]) / 4
        path = np.array([marks.on_skin(p) for p in path])
        fine = np.linspace(0, 1, max(20, int(np.linalg.norm(np.diff(path, axis=0), axis=1).sum() / 0.00015)))
        path = np.stack([np.interp(fine, t, path[:, i]) for i in range(3)], 1)
        ends = np.sin(np.pi * np.clip(fine, 0, 1)) ** 0.5
        lines.append(np.column_stack([path, deep * ends * (1 + 0.25 * np.sin(fine * 23 + rng.uniform(0, 6))), np.full(len(fine), wide)]))
    ahead = nose[1] - 0.02
    brow = marks.eye[1][2] + 0.024
    for i, high in enumerate((0.014, 0.026, 0.038)):
        bend = rng.uniform(-0.003, 0.003, 7)
        line([(x, ahead, brow + high + 0.005 * np.cos(x * 60) + b) for x, b in zip(np.linspace(-0.042, 0.042, 7) + rng.uniform(-0.006, 0.006), bend)], (0.2 + 0.8 * years) * rng.uniform(0.6, 1), 0.0017)
    for k in (1, -1):
        eye = marks.eye[k]
        out = lambda x, y, z: (eye[0] + k * x, eye[1] + y, eye[2] + z)
        # Frown, crow's feet, bags, and the folds from nose to mouth.
        line([(k * 0.0075, ahead, brow - 0.006), (k * 0.0095, ahead, brow + 0.004), (k * 0.008, ahead, brow + 0.014)], 0.3 + 0.6 * years, 0.0018)
        for tilt in (28, 10, -8, -26):
            a, far = np.radians(tilt + rng.uniform(-5, 5)), rng.uniform(0.014, 0.021)
            line([out(0.0195 + np.cos(a) * d, 0.0, 0.0 + np.sin(a) * d) for d in np.linspace(0, far, 4)], (0.15 + 0.6 * years) * rng.uniform(0.5, 1), 0.0012)
        for low, deep in ((0.0115, 0.55), (0.0165, 0.35)):
            line([out(-0.014 + 0.03 * t, -0.01, -low * np.sin(np.pi * (0.12 + 0.76 * t)) ** 0.7 - 0.002) for t in np.linspace(0, 1, 7)], (0.35 + 0.65 * years) * deep, 0.0017)
        line([(k * 0.0185, nose[1] + 0.02, nose[2] + 0.008), (k * 0.025, nose[1] + 0.02, nose[2] - 0.004), (k * (marks.wide + 0.008), mouth[1] + 0.005, mouth[2] + 0.008), (k * (marks.wide + 0.011), mouth[1] + 0.008, mouth[2] - 0.006)], 0.55 + 0.45 * years, 0.0028)
        line([(k * (marks.wide + 0.001), mouth[1], mouth[2] + 0.0005), (k * (marks.wide + 0.006), mouth[1] + 0.004, mouth[2] - 0.005)], 0.6, 0.0012)
    # Lips have creases of their own, across.
    for x in np.linspace(-0.8, 0.8, 15):
        for up in (0.0045, -0.005):
            line([(x * marks.wide, mouth[1] - 0.005, mouth[2] + up * 0.3), (x * marks.wide * 1.04, mouth[1] - 0.005, mouth[2] + up * 1.35)], rng.uniform(0.15, 0.4), 0.0005)
    return lines


SHEET = 4096


def relief(body, marks, years, rough, rng):
    """A picture over the body's own texture layout: red is how high the skin stands, green how dark a crease is.
    `rough` is how much sun and wind it has had."""
    layer = np.empty(len(body.data.loops) * 2)
    body.data.uv_layers.active.data.foreach_get("uv", layer)
    uv = layer.reshape(-1, 2) * SHEET
    loops = np.array([t.loops for t in body.data.loop_triangles])
    face = marks.skin[marks.tris].all(1) & (marks.co[marks.tris][:, :, 1].max(1) < marks.ear[1]) & (marks.co[marks.tris][:, :, 2].min(1) > marks.mouth[2] - 0.05)
    spots, places = [], []
    for corners, t in zip(uv[loops[face]], marks.co[marks.tris[face]]):
        x0, y0 = np.floor(corners.min(0)).astype(int) - 1
        x1, y1 = np.ceil(corners.max(0)).astype(int) + 2
        gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        p = np.stack([gx.ravel() + 0.5, gy.ravel() + 0.5], 1) - corners[0]
        (ax, ay), (bx, by) = corners[1] - corners[0], corners[2] - corners[0]
        det = ax * by - ay * bx
        if abs(det) < 1e-9:
            continue
        u, v = (p[:, 0] * by - p[:, 1] * bx) / det, (ax * p[:, 1] - ay * p[:, 0]) / det
        inside = (u > -0.15) & (v > -0.15) & (u + v < 1.15)
        spots.append(np.stack([gx.ravel(), gy.ravel()], 1)[inside])
        places.append(t[0] + np.outer(u[inside], t[1] - t[0]) + np.outer(v[inside], t[2] - t[0]))
    spots, places = np.vstack(spots).clip(0, SHEET - 1), np.vstack(places)
    valley, bank = np.zeros(len(places)), np.zeros(len(places))
    for line in creases(marks, years, rng):
        around = np.flatnonzero(((places > line[:, :3].min(0) - 0.008) & (places < line[:, :3].max(0) + 0.008)).all(1))
        far, near = cKDTree(line[:, :3]).query(places[around])
        q = far / line[near, 4]
        # A narrow valley between two soft banks.
        valley[around] = np.maximum(valley[around], rough * line[near, 3] * np.exp(-q ** 2))
        bank[around] = np.maximum(bank[around], rough * line[near, 3] * np.exp(-((q - 2.2) / 1.2) ** 2))
    sheet = np.zeros((SHEET, SHEET, 4), np.float32)
    sheet[:, :, 0], sheet[:, :, 3] = 0.6, 1
    sheet[spots[:, 1], spots[:, 0], 0] = 0.6 - 0.55 * valley.clip(0, 1) + 0.2 * bank.clip(0, 1)
    sheet[spots[:, 1], spots[:, 0], 1] = valley.clip(0, 1)
    made = bpy.data.images.new(f"{body.name}.relief", SHEET, SHEET, alpha=False, float_buffer=False)
    made.colorspace_settings.name = "Non-Color"
    made.pixels.foreach_set(sheet.ravel())
    made.pack()
    return made


def paint(body, marks, grown, kohl=0.0):
    """Where skin is red from the sun, dark around the eyes, oily, lined with `kohl` or shaded by stubble, as attributes
    of the mesh."""
    co, nose = marks.co, marks.nose
    near = lambda at, size: np.exp(-(((co - at) / size) ** 2).sum(1))
    sockets = sum(near(marks.eye[k] + [-k * 0.004, -0.012, -0.002], (0.02, 0.03, 0.0125)) for k in (1, -1))
    cheeks = sum(near([marks.eye[k][0] * 1.25, marks.eye[k][1] - 0.005, nose[2] + 0.006], (0.022, 0.04, 0.016)) for k in (1, -1))
    tip = near(nose + [0, 0.008, 0.004], (0.014, 0.022, 0.016))
    brow = near([0, nose[1] + 0.02, marks.eye[1][2] + 0.045], (0.045, 0.05, 0.018))
    flush = np.clip(0.7 * cheeks + 0.35 * tip + 0.3 * brow + 0.6 * marks.ears, 0, 1)
    oil = np.clip(0.9 * tip + 0.7 * brow + 0.4 * cheeks + near(nose + [0, 0.012, 0.025], (0.009, 0.03, 0.03)), 0, 1)
    # The edges of the lids are where skin all but touches the eye.
    lids = kohl * sum(smooth(0.0036, 0.0012, np.abs(np.linalg.norm(co - marks.eye[k], axis=1) - marks.ball)) for k in (1, -1)).clip(0, 1)
    for name, values in (("kohl", lids), ("flush", flush), ("socket", sockets), ("oil", oil), ("lip", marks.lips * 1.0), ("stubble", grown)):
        layer = body.data.attributes.new(name, "FLOAT", "POINT")
        layer.data.foreach_set("value", np.ascontiguousarray(values, np.float32))


def skin_material(name, pictures, dark, relief_image):
    """`pictures` are the light and the dark skin of MakeHuman; `dark` mixes them."""
    from people import image, nodes
    material = bpy.data.materials.new(f"{name}.skin")
    tree, shader = nodes(material)
    rng, link = dice(name + "skin"), tree.links.new
    def node(kind, **inputs):
        made = tree.nodes.new(kind)
        for key, value in inputs.items():
            made.inputs[key.replace("_", " ")].default_value = value
        return made
    def blend(share, a, b, how="MIX"):
        mix = tree.nodes.new("ShaderNodeMix")
        mix.data_type, mix.blend_type = "RGBA", how
        for socket, value in ((mix.inputs[0], share), (mix.inputs[6], a), (mix.inputs[7], b)):
            if isinstance(value, bpy.types.NodeSocket):
                link(value, socket)
            else:
                socket.default_value = value if isinstance(value, float) else (*value, 1)
        return mix.outputs[2]
    def math(how, a, b):
        made = tree.nodes.new("ShaderNodeMath")
        made.operation, made.use_clamp = how, True
        for socket, value in zip(made.inputs, (a, b)):
            if isinstance(value, bpy.types.NodeSocket):
                link(value, socket)
            else:
                socket.default_value = value
        return made.outputs[0]
    def painted(key):
        made = tree.nodes.new("ShaderNodeAttribute")
        made.attribute_name = key
        return made.outputs["Fac"]
    def noise(scale, detail, low, high):
        ramp = tree.nodes.new("ShaderNodeMapRange")
        ramp.inputs["From Min"].default_value, ramp.inputs["From Max"].default_value = low, high
        link(node("ShaderNodeTexNoise", Scale=scale, Detail=detail).outputs[0], ramp.inputs["Value"])
        return ramp.outputs[0]
    light, deep = (image(tree, path) for path in pictures)
    shade = blend(dark, light.outputs[0], deep.outputs[0])
    tone = node("ShaderNodeHueSaturation", Value=0.8 * rng.uniform(0.92, 1.06), Saturation=rng.uniform(0.92, 1.06))
    link(shade, tone.inputs["Color"])
    color = tone.outputs[0]
    # Blotches, a tan that is never even, and spots from years outdoors.
    color = blend(math("MULTIPLY", noise(28, 3, 0.42, 0.68), 0.3), color, (0.9, 0.7, 0.58), "MULTIPLY")
    color = blend(math("MULTIPLY", noise(330, 2, 0.66, 0.74), 0.4), color, (0.5, 0.36, 0.28), "MULTIPLY")
    color = blend(math("MULTIPLY", painted("flush"), 0.42), color, (1.0, 0.72, 0.64), "MULTIPLY")
    color = blend(math("MULTIPLY", painted("socket"), 0.5), color, (0.6, 0.45, 0.4), "MULTIPLY")
    color = blend(math("MULTIPLY", painted("lip"), 0.62), color, (0.2, 0.088, 0.062))
    color = blend(math("MULTIPLY", painted("stubble"), 0.5), color, (0.34, 0.3, 0.28), "MULTIPLY")
    color = blend(math("MULTIPLY", painted("kohl"), 0.9), color, (0.012, 0.009, 0.008))
    lines = tree.nodes.new("ShaderNodeTexImage")
    lines.image = relief_image
    parts = tree.nodes.new("ShaderNodeSeparateColor")
    link(lines.outputs[0], parts.inputs[0])
    color = blend(math("MULTIPLY", parts.outputs[1], 0.32), color, (0.5, 0.33, 0.27), "MULTIPLY")
    link(color, shader.inputs["Base Color"])
    pores = node("ShaderNodeTexNoise", Scale=900.0, Detail=3.0).outputs[0]
    shine = math("SUBTRACT", math("ADD", 0.5, math("MULTIPLY", pores, 0.12)), math("MULTIPLY", painted("oil"), 0.17))
    link(shine, shader.inputs["Roughness"])
    shader.inputs["Subsurface Weight"].default_value = 0.14
    shader.inputs["Subsurface Radius"].default_value = (0.012, 0.005, 0.003)
    normal = None
    for height, strength, distance in ((shade, 0.35, 0.003), (parts.outputs[0], 1.0, 0.0016), (pores, 0.3, 0.0008), (node("ShaderNodeTexNoise", Scale=170.0, Detail=4.0).outputs[0], 0.25, 0.0016)):
        bump = node("ShaderNodeBump", Strength=strength, Distance=distance)
        link(height, bump.inputs["Height"])
        if normal:
            link(normal, bump.inputs["Normal"])
        normal = bump.outputs[0]
    link(normal, shader.inputs["Normal"])
    return material


def hair_material(color=(0.016, 0.011, 0.008), grey=0.02):
    from people import nodes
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
    shader.inputs["Roughness"].default_value, shader.inputs["Specular IOR Level"].default_value = 0.6, 0.2
    return material


def strands(body, key, points, material, thick=0.00024, bone="head"):
    """Hairs that follow a bone. `points` has (hair, step, xyz) on the body at rest."""
    count, steps, _ = points.shape
    curves = bpy.data.hair_curves.new(f"{body.name}.{key}")
    curves.add_curves([steps] * count)
    curves.points.foreach_set("position", points.ravel().astype(np.float32))
    taper = thick * (1 - 0.8 * np.linspace(0, 1, steps) ** 2)
    curves.points.foreach_set("radius", np.tile(taper, count).astype(np.float32))
    curves.materials.append(material)
    made = bpy.data.objects.new(f"{body.name}.{key}", curves)
    bpy.context.scene.collection.objects.link(made)
    made.parent, made.parent_type, made.parent_bone = body.find_armature(), "BONE", bone
    bpy.context.view_layer.update()
    made.matrix_world = body.matrix_world
    return made


def sow(marks, grows, count, rng):
    """Random places on the skin where `grows` (per vertex) is above zero: (place, normal, how densely it grows there)."""
    co, tris = marks.co, marks.tris
    weight = grows[tris].mean(1)
    a, b, c = co[tris[:, 0]], co[tris[:, 1]], co[tris[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) * weight
    pick = rng.choice(len(tris), count, p=area / area.sum())
    u, v = rng.random((2, count))
    u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
    w = np.stack([1 - u - v, u, v], 1)
    blend = lambda q: np.einsum("ij,ij...->i...", w, q[tris[pick]])
    return blend(co), blend(marks.normal), blend(grows)


def whiskers(marks, moustache):
    """Where the beard grows, and how much of that is moustache, per vertex."""
    co, mouth, wide = marks.co, marks.mouth, marks.wide
    face = mouth[1] - 0.005  # Most forward is most negative.
    x, y, z = np.abs(co[:, 0]), co[:, 1] - face, co[:, 2] - mouth[2]
    # The upper edge runs from beside the mouth up to the sideburn; the lower edge follows the jaw.
    edge = -0.012 + smooth(0.03, 0.1, y) * 0.085
    jaw = smooth(0.008, -0.004, z - edge) * smooth(-0.07, -0.045, z + y * 0.15) * smooth(0.118, 0.095, y)
    chin = smooth(-0.006, -0.012, z) * smooth(-0.085, -0.06, z) * smooth(wide * 2.2, wide * 1.6, x) * smooth(0.06, 0.04, y)
    # Joins the moustache to the beard beside the mouth.
    corner = smooth(wide * 1.0, wide * 1.15, x) * smooth(wide * 2, wide * 1.6, x) * smooth(0.016, 0.006, z) * smooth(-0.05, -0.02, z) * smooth(0.05, 0.03, y)
    lip = smooth(0.004, 0.008, z) * smooth(0.021, 0.014, z + x * 0.25) * smooth(wide * 1.35, wide * 1.05, x) * smooth(0.03, 0.02, y) * moustache
    # The throat stays bare.
    jaw = jaw * (1 - smooth(-0.3, -0.6, marks.normal[:, 1]) * smooth(0.025, 0.035, y) * smooth(-0.03, -0.04, z))
    return np.maximum.reduce([jaw, chin, lip, corner]) * (marks.skin & ~marks.ears & ~marks.lips), lip


def beard(body, marks, length, color, grey, rng, count=30000, moustache=True):
    """Strands on jaw, chin and upper lip."""
    grows, lip = whiskers(marks, moustache)
    root, out, dense = sow(marks, grows, count, rng)
    is_lip = (np.abs(root[:, 2] - marks.mouth[2] - 0.011) < 0.009) & (np.abs(root[:, 0]) < marks.wide * 1.3) & (lip.max() > 0)
    # Hairs hang together in locks, which part and cross.
    lean = np.stack([np.sin(root @ w + p) for w, p in zip(rng.normal(0, 160, (3, 3)), rng.uniform(0, 6, 3))], 1)
    down = np.stack([np.sign(root[:, 0]) * is_lip * 1.4, np.full(count, -0.25), np.full(count, -1.0)], 1)
    way = out * 0.5 + down * 0.7 + lean * 0.22 + rng.normal(0, 0.11, (count, 3))
    way /= np.linalg.norm(way, axis=1)[:, None]
    # A long beard hangs from the chin; on the cheeks it is trimmed.
    length = np.minimum(length, 0.05 + (length - 0.05) * np.exp(-(root[:, 0] / 0.034) ** 2))
    long = length * (0.55 + 0.45 * rng.random(count)) * (0.3 + 0.7 * dense) * np.where(is_lip, 0.55, 1)
    curl = np.cross(way, rng.normal(0, 1, (count, 3))) * (long * 0.14)[:, None]
    steps = np.linspace(0, 1, 5)
    points = np.stack([root - way * 0.001 + way * (long * t)[:, None] + down * (long * 0.3 * t ** 2)[:, None] + curl * np.sin(t * 5) for t in steps], 1)
    return strands(body, "beard", points, hair_material(color, grey), 0.00017)


def brows(body, marks, cards, color, grey, rng, full=1.0):
    """Hairs along the brows, over the flat ones of MakeHuman. Inner hairs stand up, outer ones lie along."""
    from people import coordinates
    flat, points = coordinates(cards.data), []
    for k in (1, -1):
        side = flat[flat[:, 0] * k > 0]
        x = np.abs(side[:, 0])
        low, high = np.percentile(x, (4, 97))
        places = np.linspace(low, high, 9)
        height = np.array([np.median(side[np.abs(x - p) < (high - low) / 9][:, 2]) for p in places])
        count = int(620 * full)
        t = rng.beta(1.1, 1.3, count)
        at = low + (high - low) * t
        thick = 0.0042 * full * (1 - 0.62 * t) * np.clip(t / 0.06, 0.4, 1)
        up = rng.uniform(-1, 1, count)
        root = np.stack([k * at, np.full(count, side[:, 1].min()), np.interp(at, places, height) + up * thick - 0.001], 1)
        for i in range(count):
            hit, normal, _, _ = marks.tree.find_nearest(Vector(root[i]))
            normal = np.array(normal) * (1 if normal.y < 0 else -1)
            way = np.array([k * (0.25 + 1.2 * t[i]), 0, 0.95 - 1.15 * t[i] - up[i] * 0.35]) + normal * 0.3 + rng.normal(0, 0.12, 3)
            way /= np.linalg.norm(way)
            long = rng.uniform(0.006, 0.0105) * (1 - 0.25 * t[i])
            points.append([np.array(hit) + way * long * s - normal * (0.0004 - 0.0011 * s * (1 - s)) for s in (0, 0.35, 0.7, 1)])
    return strands(body, "brows", np.array(points), hair_material(color, grey), 0.00015)


def crop(body, marks, color, grey, rng, scalp=False):
    """Short hair at temples and nape, which headgear leaves in sight, and under a loose hood on the whole `scalp`."""
    count = 26000 if scalp else 9000
    co = marks.co
    y, z = co[:, 1], co[:, 2]
    line = marks.eye[1][1] + 0.036
    temple = smooth(line, line + 0.008, y) * smooth(marks.ear[2] - 0.004, marks.ear[2] + 0.012, z)
    nape = smooth(marks.ear_back - 0.004, marks.ear_back + 0.006, y) * smooth(marks.ear_low - 0.035, marks.ear_low - 0.015, z)
    grows = np.maximum(temple, nape) * (marks.skin & ~marks.ears) * smooth(marks.ear_high + 0.06, marks.ear_high + 0.04, z)
    if scalp:
        line = (z - marks.eye[1][2] - 0.064) + 1.2 * (y - marks.eye[1][1])
        grows = np.maximum(grows, smooth(0, 0.01, line) * smooth(marks.ear_high - 0.01, marks.ear_high + 0.005, z) * marks.skin)
    root, out, dense = sow(marks, grows, count, rng)
    # Down at the sides, backwards on top.
    above = smooth(marks.ear_high, marks.ear_high + 0.05, root[:, 2])[:, None]
    way = out * 0.3 + np.array([0, 0.35, -0.9]) * (1 - above) + np.array([0, 1.0, 0.0]) * above + rng.normal(0, 0.15, (count, 3))
    way /= np.linalg.norm(way, axis=1)[:, None]
    long = rng.uniform(0.006, 0.013, count) * (0.4 + 0.6 * dense)
    points = np.stack([root + way * (long * t)[:, None] + out * 0.0008 * np.sin(np.pi * t) for t in (0, 0.5, 1)], 1)
    return strands(body, "crop", points, hair_material(color, grey), 0.00016)


def groom(body):
    """Takes away hairs that would come out through what is worn on the head."""
    from people import coordinates
    world = lambda ob, co: co @ np.array(ob.matrix_world)[:3, :3].T + np.array(ob.matrix_world)[:3, 3]
    hairs = {}
    for ob in bpy.data.objects:
        if ob.type == "CURVES" and ob.name.startswith(body.name + "."):
            flat = np.empty(len(ob.data.points) * 3, np.float32)
            ob.data.points.foreach_get("position", flat)
            hairs[ob] = world(ob, flat.reshape(-1, 3)).reshape(len(ob.data.curves), -1, 3)
    low, verts, sides = min(points[:, :, 2].min() for points in hairs.values()), [], []
    for ob in bpy.data.objects:
        if ob.type == "MESH" and not ob.name.startswith(body.name) and not ob.get("gear") and len(ob.data.vertices):
            co = world(ob, coordinates(ob.data))
            if co[:, 2].max() > low:
                ob.data.calc_loop_triangles()
                sides += [tuple(len(verts) + i for i in t.vertices) for t in ob.data.loop_triangles]
                verts += co.tolist()
    if not verts:
        return
    worn = BVHTree.FromPolygons(verts, sides, all_triangles=True)
    def crosses(a, b):
        way = Vector(b - a)
        return worn.ray_cast(Vector(a), way.normalized(), way.length + 0.001)[0] is not None
    for ob, points in hairs.items():
        half = points.shape[1] // 2
        gone = [i for i, path in enumerate(points) if crosses(path[0], path[half]) or crosses(path[half], path[-1])]
        if len(gone) == len(points):
            bpy.data.objects.remove(ob)
        elif gone:
            ob.data.remove_curves(indices=gone)
