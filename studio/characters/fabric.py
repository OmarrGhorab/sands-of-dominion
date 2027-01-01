"""Materials of clothes and gear. Patterns come from the `weave` map, which is in metres."""
import bpy

from people import nodes


class Mix:
    """Short names for building a node tree."""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.tree, self.shader = nodes(self.material)

    def node(self, kind, **inputs):
        made = self.tree.nodes.new(kind)
        for key, value in inputs.items():
            key = key.replace("_", " ")
            self.plug(made, key, value)
        return made

    def plug(self, node, key, value):
        socket = node.inputs[key]
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = (*value, 1) if isinstance(value, (tuple, list)) and len(value) == 3 and socket.type == "RGBA" else value

    def math(self, operation, a, b=0.0, clamp=False):
        made = self.tree.nodes.new("ShaderNodeMath")
        made.operation, made.use_clamp = operation, clamp
        self.plug(made, 0, a)
        self.plug(made, 1, b)
        return made.outputs[0]

    def blend(self, factor, a, b, mode="MIX"):
        made = self.tree.nodes.new("ShaderNodeMix")
        made.data_type, made.blend_type = "RGBA", mode
        for key, value in ((0, factor), (6, a), (7, b)):
            self.plug(made, key, value)
        return made.outputs[2]

    def attribute(self, name):
        made = self.tree.nodes.new("ShaderNodeAttribute")
        made.attribute_name = name
        return made.outputs["Fac"]

    def weave(self, scale=1.0):
        uv = self.tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "weave"
        return self.node("ShaderNodeMapping", Vector=uv.outputs[0], Scale=(scale, scale, scale)).outputs[0]

    def place(self):
        """Position in the rest pose, so that patterns stick to the cloth."""
        return self.tree.nodes.new("ShaderNodeTexCoord").outputs["Object"]

    def noise(self, scale, detail=4.0, vector=None, rough=0.55):
        return self.node("ShaderNodeTexNoise", Vector=vector or self.place(), Scale=scale, Detail=detail, Roughness=rough).outputs[0]

    def ramp(self, value, low, high):
        made = self.tree.nodes.new("ShaderNodeMapRange")
        made.interpolation_type = "SMOOTHSTEP"
        for key, v in zip(("Value", "From Min", "From Max"), (value, low, high)):
            self.plug(made, key, v)
        return made.outputs[0]

    def bump(self, height, strength, distance, under=None):
        made = self.node("ShaderNodeBump", Height=height, Strength=strength, Distance=distance)
        if under:
            self.tree.links.new(under, made.inputs["Normal"])
        return made.outputs[0]

    def done(self, color, rough, metal=0.0, normal=None):
        for key, value in (("Base Color", color), ("Roughness", rough), ("Metallic", metal)):
            self.plug(self.shader, key, value)
        if normal:
            self.tree.links.new(normal, self.shader.inputs["Normal"])
        return self.material

    def dusty(self, color, amount=0.5):
        """Dust from the road on the lower legs and hems, and dirt where cloth folds in."""
        geometry = self.tree.nodes.new("ShaderNodeSeparateXYZ")
        self.tree.links.new(self.place(), geometry.inputs[0])
        low = self.ramp(self.math("ADD", geometry.outputs[2], self.math("MULTIPLY", self.noise(6), 0.5)), 0.85, 0.25)
        color = self.blend(self.math("MULTIPLY", low, amount), color, (0.40, 0.27, 0.15))
        crevice = self.node("ShaderNodeAmbientOcclusion", Distance=0.05)
        return self.blend(self.math("MULTIPLY", self.ramp(crevice.outputs[1], 0.75, 0.2), 0.55), color, (0.05, 0.03, 0.02))


def cloth(name, color, trim=None, coarse=1.0, sheen=0.06, dust=0.5, stripes=None):
    """Wool or linen. `trim` colours the borders; `stripes` is a colour for woven bands."""
    m = Mix(name)
    if stripes:
        row = m.tree.nodes.new("ShaderNodeSeparateXYZ")
        m.tree.links.new(m.weave(), row.inputs[0])
        band = m.math("GREATER_THAN", m.math("FRACT", m.math("MULTIPLY", row.outputs[0], 16)), 0.72)
        color = m.blend(m.math("MULTIPLY", band, 0.85), color, stripes)
    faded = m.blend(m.math("MULTIPLY", m.ramp(m.noise(4, 5), 0.35, 0.75), 0.5), color, (0.62, 0.5, 0.36), "SOFT_LIGHT")
    faded = m.blend(m.math("MULTIPLY", m.ramp(m.noise(30, 4), 0.45, 0.75), 0.16), faded, (0.03, 0.02, 0.015))
    if trim:
        across = m.attribute("edge")
        inside = m.math("MULTIPLY", m.math("GREATER_THAN", across, 0.05), m.math("LESS_THAN", across, 1.0))
        row = m.tree.nodes.new("ShaderNodeSeparateXYZ")
        m.tree.links.new(m.weave(), row.inputs[0])
        beat = m.math("ABSOLUTE", m.math("SUBTRACT", m.math("FRACT", m.math("MULTIPLY", row.outputs[0], 22)), 0.5))
        rise = m.math("ABSOLUTE", m.math("SUBTRACT", across, 0.52))
        lozenge = m.math("ADD", beat, rise)
        ring = m.math("MULTIPLY", m.math("GREATER_THAN", lozenge, 0.22), m.math("LESS_THAN", lozenge, 0.36))
        dot = m.math("LESS_THAN", lozenge, 0.1)
        line = m.math("GREATER_THAN", rise, 0.39)
        gold = m.math("MAXIMUM", m.math("MAXIMUM", ring, dot), line)
        motif = m.blend(gold, tuple(c * 0.13 for c in trim), trim)
        faded = m.blend(inside, faded, motif)
    def threads(axis):
        wave = m.node("ShaderNodeTexWave", Vector=m.weave(), Scale=220 / coarse, Distortion=2.0, Detail=1.0)
        wave.bands_direction = axis
        return wave.outputs[1]
    thread = m.math("MULTIPLY", threads("X"), threads("Y"))
    faded = m.blend(m.math("MULTIPLY", m.math("SUBTRACT", 1.0, thread), 0.2), faded, (0.02, 0.015, 0.012))
    # Small creases that are too fine for the mesh.
    crumple = m.math("ABSOLUTE", m.math("SUBTRACT", m.noise(11, 3), 0.5))
    normal = m.bump(thread, 0.35, 0.0009 * coarse, m.bump(m.noise(40 / coarse, 5), 0.18, 0.004, m.bump(m.math("MINIMUM", crumple, 0.12), 0.45, 0.03)))
    m.shader.inputs["Sheen Weight"].default_value = sheen
    m.shader.inputs["Sheen Roughness"].default_value = 0.5
    tone = m.dusty(faded, dust)
    m.plug(m.shader, "Sheen Tint", tone)
    return m.done(tone, 0.9, 0.0, normal)


def painted(name, color, gold, size, star=(0.0, 0.0, 0.42), ring=None):
    """The face of a shield: an eight-pointed star, and a border band. `ring` is the (inner, outer) radius of the band of
    a round shield; other shapes take their border from the `edge` attribute."""
    m = Mix(name)
    dark = tuple(c * 0.16 for c in gold)
    place = m.tree.nodes.new("ShaderNodeSeparateXYZ")
    m.tree.links.new(m.weave(1 / size), place.inputs[0])
    x, z = m.math("SUBTRACT", place.outputs[0], star[0]), m.math("SUBTRACT", place.outputs[1], star[1])
    within = lambda v, low, high: m.math("MULTIPLY", m.math("GREATER_THAN", v, low), m.math("LESS_THAN", v, high))
    square = m.math("MAXIMUM", m.math("ABSOLUTE", x), m.math("ABSOLUTE", z))
    diamond = m.math("MULTIPLY", m.math("ADD", m.math("ABSOLUTE", x), m.math("ABSOLUTE", z)), 0.7071)
    shape, woven = m.math("MINIMUM", square, diamond), m.math("MAXIMUM", square, diamond)
    r = star[2]
    tone = m.blend(m.math("LESS_THAN", shape, r), color, dark)
    tone = m.blend(m.math("LESS_THAN", woven, r), tone, color)
    for field, at in ((shape, r), (square, r), (diamond, r), (shape, r * 1.16)):
        line = within(field, at - 0.016, at + 0.016)
        if at == r and field is not shape:
            line = m.math("MULTIPLY", line, m.math("LESS_THAN", shape, r))
        tone = m.blend(line, tone, gold)
    if ring:
        reach = m.math("SQRT", m.math("ADD", m.math("MULTIPLY", place.outputs[0], place.outputs[0]), m.math("MULTIPLY", place.outputs[1], place.outputs[1])))
        across = m.math("DIVIDE", m.math("SUBTRACT", reach, ring[0]), ring[1] - ring[0])
        along = m.math("MULTIPLY", m.math("ARCTAN2", place.outputs[0], place.outputs[1]), 24 / 6.28319)
    else:
        across, along = m.attribute("edge"), m.math("MULTIPLY", m.math("ADD", place.outputs[0], place.outputs[1]), 9)
    beat, rise = m.math("ABSOLUTE", m.math("SUBTRACT", m.math("FRACT", along), 0.5)), m.math("ABSOLUTE", m.math("SUBTRACT", across, 0.5))
    lozenge = m.math("ADD", beat, rise)
    motif = m.math("MAXIMUM", m.math("MAXIMUM", within(lozenge, 0.24, 0.35), m.math("LESS_THAN", lozenge, 0.1)), m.math("GREATER_THAN", rise, 0.4))
    tone = m.blend(within(across, 0.0, 1.0), tone, m.blend(motif, dark, gold))
    # Cuts from use show the wood.
    scratch = m.noise(1, 7, m.node("ShaderNodeMapping", Vector=m.place(), Scale=(60, 60, 9), Rotation=(0, 0.6, 0)).outputs[0], 0.7)
    wear = m.math("MULTIPLY", m.ramp(scratch, 0.62, 0.7), m.ramp(m.noise(7, 5), 0.42, 0.62))
    tone = m.blend(m.math("MULTIPLY", wear, 0.85), tone, (0.16, 0.09, 0.045))
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(11, 6), 0.45, 0.8), 0.45), tone, (0.03, 0.018, 0.01))
    return m.done(tone, m.math("ADD", 0.42, m.math("MULTIPLY", m.noise(30), 0.3)), 0.0, m.bump(m.math("SUBTRACT", m.noise(60, 5), wear), 0.25, 0.002))


def leather(name, color=(0.10, 0.045, 0.02), shine=0.5, dust=0.35):
    m = Mix(name)
    scuffs = m.ramp(m.noise(18, 6), 0.45, 0.75)
    worn = m.blend(scuffs, color, tuple(min(1, c * 1.8) for c in color))
    # Seams, where an object has them: a groove with a row of stitches at both sides.
    near = m.attribute("seam")
    groove = m.ramp(near, 0.0182, 0.0197)
    way = m.tree.nodes.new("ShaderNodeSeparateXYZ")
    m.tree.links.new(m.place(), way.inputs[0])
    dash = m.math("GREATER_THAN", m.math("SINE", m.math("MULTIPLY", m.math("ADD", m.math("ADD", way.outputs[0], way.outputs[1]), way.outputs[2]), 950)), -0.2)
    thread = m.math("MULTIPLY", dash, m.math("MULTIPLY", m.ramp(near, 0.0148, 0.0155), m.ramp(near, 0.0172, 0.0165)))
    worn = m.blend(m.math("MULTIPLY", groove, 0.75), worn, tuple(c * 0.25 for c in color))
    worn = m.blend(thread, worn, (0.3, 0.2, 0.11))
    # Mud dries on whatever comes near the ground.
    mud = m.math("MULTIPLY", m.ramp(m.math("ADD", way.outputs[2], m.math("MULTIPLY", m.noise(16, 8, rough=0.7), 0.2)), 0.16, 0.08), 0.6)
    tone = m.blend(mud, m.dusty(worn, dust), (0.27, 0.185, 0.11))
    rough = m.math("ADD", m.math("ADD", m.math("MULTIPLY", m.noise(22), 0.3), 0.72 - shine * 0.5), m.math("MULTIPLY", mud, 0.4), True)
    grain = m.node("ShaderNodeTexVoronoi", Vector=m.place(), Scale=260.0)
    normal = m.bump(grain.outputs[0], 0.35, 0.0012, m.bump(m.noise(40, 5), 0.35, 0.005))
    normal = m.bump(m.math("SUBTRACT", thread, m.math("MULTIPLY", groove, 2)), 0.8, 0.0012, normal)
    return m.done(tone, rough, 0.0, normal)


def steel(name="steel", color=(0.42, 0.42, 0.43), rough=0.28, rust=0.25, hammered=0.35):
    m = Mix(name)
    dents = m.node("ShaderNodeTexVoronoi", Vector=m.place(), Scale=42.0)
    dents.feature = "SMOOTH_F1"
    scratch = m.noise(90, 8, rough=0.75)
    tone = m.blend(m.ramp(m.noise(9, 6), 0.35, 0.7), color, tuple(c * 0.55 for c in color))
    crevice = m.node("ShaderNodeAmbientOcclusion", Distance=0.03)
    stain = m.math("MULTIPLY", m.ramp(m.math("ADD", m.noise(26, 7), m.math("MULTIPLY", crevice.outputs[1], -0.35)), 0.22, 0.42), rust)
    tone = m.blend(stain, tone, (0.11, 0.05, 0.025))
    shine = m.math("ADD", m.math("MULTIPLY", scratch, 0.35), rough)
    metal = m.math("SUBTRACT", 1.0, m.math("MULTIPLY", stain, 0.7))
    return m.done(tone, shine, metal, m.bump(scratch, 0.08, 0.001, m.bump(dents.outputs[0], hammered * 0.35, 0.006)))


def brass(name="brass"):
    return steel(name, (0.62, 0.38, 0.13), 0.25, 0.3, 0.15)


def mail(name="mail", color=(0.33, 0.33, 0.34), ring=0.011):
    """Linked rings in staggered rows, drawn by distance to each ring's circle."""
    m = Mix(name)
    def rings(shift):
        vector = m.node("ShaderNodeMapping", Vector=m.weave(1 / ring), Location=(shift, shift, 0)).outputs[0]
        cell = m.node("ShaderNodeVectorMath", **{})
        cell.operation = "FRACTION"
        m.tree.links.new(vector, cell.inputs[0])
        off = m.tree.nodes.new("ShaderNodeVectorMath")
        off.operation = "DISTANCE"
        flat = m.node("ShaderNodeMapping", Vector=cell.outputs[0], Scale=(1, 1, 0)).outputs[0]
        m.tree.links.new(flat, off.inputs[0])
        off.inputs[1].default_value = (0.5, 0.5, 0)
        return m.ramp(m.math("ABSOLUTE", m.math("SUBTRACT", off.outputs["Value"], 0.4)), 0.17, 0.0)
    height = m.math("MAXIMUM", rings(0.0), rings(0.5))
    tone = m.blend(height, (0.018, 0.015, 0.013), color)
    tone = m.blend(m.math("MULTIPLY", m.ramp(m.noise(7, 6), 0.45, 0.75), 0.5), tone, (0.10, 0.055, 0.03))
    return m.done(tone, 0.42, m.math("MULTIPLY", height, 0.95), m.bump(height, 0.8, 0.004))


def wood(name="wood", color=(0.16, 0.085, 0.04)):
    m = Mix(name)
    vector = m.node("ShaderNodeMapping", Vector=m.place(), Scale=(1, 1, 0.08)).outputs[0]
    grain = m.noise(70, 6, vector)
    tone = m.blend(m.ramp(grain, 0.3, 0.7), tuple(c * 0.45 for c in color), tuple(min(1, c * 1.5) for c in color))
    return m.done(tone, 0.62, 0.0, m.bump(grain, 0.3, 0.002))


def plain(name, color, rough=0.6, metal=0.0):
    return Mix(name).done(color, rough, metal)


def smoulder(name):
    """Charred cord that still glows in places."""
    m = Mix(name)
    alive = m.ramp(m.noise(55, 3), 0.42, 0.62)
    m.tree.links.new(m.blend(alive, (0.02, 0.002, 0.0), (1.0, 0.17, 0.02)), m.shader.inputs["Emission Color"])
    m.shader.inputs["Emission Strength"].default_value = 5.0
    return m.done((0.012, 0.01, 0.009), 0.95)


def glow(name, color, strength):
    m = Mix(name)
    m.shader.inputs["Emission Color"].default_value = (*color, 1)
    m.shader.inputs["Emission Strength"].default_value = strength
    return m.done(color, 0.9)
