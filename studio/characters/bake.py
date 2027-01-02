"""Turns a finished character into what the game draws: one light mesh in three levels of detail, three pictures wrapped
around it, and its movements as bone matrices. Usage: python bake.py <folder of portraits> <output folder> <name>...

The light mesh is the outline of everything worn, as if shrink-wrapped; what the wrapping loses comes back through the
pictures. Weapons and shields are thinned separately so that blades stay sharp."""
import heapq
import json
import math
import struct
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy import ndimage, sparse
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

sys.path.insert(0, str(Path(__file__).parent))
import clips
import motion
from people import active, coordinates

CELL, SKIN, BALL = 0.0095, 0.0075, 0.026
SIZE = 1024
LEVELS = (1.0, 0.3, 0.085)
FINE = 2e-5
TEAM = ("team", "team_plain", "flag", "team_cord", "round", "kite", "tower")
FINGERS = ("thumb_", "index_", "middle_", "ring_", "pinky_")


def owner(bone):
    """Small bones move with the one they hang from."""
    side = bone[-2:]
    if bone.startswith(FINGERS):
        return "hand" + side
    return "pelvis" if bone == "Root" else bone


class Cloud:
    """The surface of some objects as triangles, with the bones that move each corner."""

    def __init__(self, objects, prefix):
        depsgraph = bpy.context.evaluated_depsgraph_get()
        verts, tris, weights, self.bones, base = [], [], [], {}, 0
        for ob in objects:
            seen = ob.evaluated_get(depsgraph)
            mesh = seen.to_mesh()
            mesh.calc_loop_triangles()
            co = np.empty(len(mesh.vertices) * 3); mesh.vertices.foreach_get("co", co)
            world = np.array(ob.matrix_world)
            co = co.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]
            tri = np.empty(len(mesh.loop_triangles) * 3, dtype=int); mesh.loop_triangles.foreach_get("vertices", tri)
            verts.append(co); tris.append(tri.reshape(-1, 3) + base); base += len(co)
            held = ob.get("gear") in ("held", "tool")
            groups = {g.index: self.bones.setdefault(prefix + ("held" + g.name[-2:] if held else owner(g.name)), len(self.bones)) for g in ob.vertex_groups if moves(ob, g.name)}
            for v in mesh.vertices:
                weights.append({})
                for g in v.groups:
                    if g.group in groups and g.weight > 0.01:
                        weights[-1][groups[g.group]] = weights[-1].get(groups[g.group], 0) + g.weight
            if ob.parent_type == "BONE":
                bone = self.bones.setdefault(prefix + owner(ob.parent_bone), len(self.bones))
                for w in weights[-len(co):]:
                    w[bone] = 1.0
            seen.to_mesh_clear()
        self.verts, self.tris = np.vstack(verts), np.vstack(tris)
        self.weights = np.zeros((len(self.verts), len(self.bones)), np.float32)
        for i, w in enumerate(weights):
            for b, value in w.items():
                self.weights[i, b] = value
        self.weights /= self.weights.sum(1, keepdims=True).clip(1e-6)

    def sample(self, space=0.0045):
        """Points spread evenly over the surface: (places, corner indices, corner shares)."""
        a, b, c = (self.verts[self.tris[:, i]] for i in range(3))
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
        rng = np.random.default_rng(1)
        pick = np.repeat(np.arange(len(area)), rng.poisson(area / space ** 2))
        pick = np.r_[pick, np.arange(len(area))]
        u, v = rng.random((2, len(pick)))
        u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
        share = np.stack([1 - u - v, u, v], 1)
        corners = self.tris[pick]
        return (self.verts[corners] * share[..., None]).sum(1), corners, share


def moves(ob, group):
    rig = ob.find_armature()
    return rig is not None and group in rig.data.bones


def wrap(cloud):
    """The outline of the cloud as seen from outside. What a ball of radius BALL cannot reach counts as inside, or the
    gaps between layers of clothing would turn into thousands of hidden triangles."""
    points, _, _ = cloud.sample()
    edge = BALL + 3 * CELL
    low = points.min(0) - edge
    shape = np.ceil((points.max(0) + edge - low) / CELL).astype(int)
    grid = np.stack(np.meshgrid(*[np.arange(n) for n in shape], indexing="ij"), -1).reshape(-1, 3) * CELL + low
    tree = cKDTree(points)
    far = tree.query(grid, distance_upper_bound=BALL + 2 * CELL, workers=-1)[0].clip(max=BALL + 2 * CELL).reshape(shape)
    labels, _ = ndimage.label(far > BALL)
    open_air = labels == labels[0, 0, 0]
    # Back from where the ball's centre can be to what it touches. Next to the surface the true distance is finer.
    depth = ndimage.distance_transform_edt(~open_air) * CELL - (BALL - SKIN)
    solid = np.where(depth < 2 * CELL, np.maximum(depth, SKIN - far), depth)
    verts, faces, _, _ = marching_cubes(solid, 0.0, spacing=(CELL,) * 3)
    verts = verts + low
    near, at = tree.query(verts, workers=-1)
    pull = np.clip((near - 0.001) / near.clip(1e-6), 0, 1) * np.clip((0.02 - near) / 0.008, 0, 1)
    verts = verts + (points[at] - verts) * pull[:, None]
    return smooth(verts, faces), faces[:, ::-1] if outward(verts, faces) < 0 else faces


def seen(verts, faces, top):
    """Leaves out what a skirt hides of the legs below `top`, or knees would come through the cloth with every step. The
    rays that look for open air also look steeply down, so the legs reach well up under the hem."""
    tree = BVHTree.FromPolygons(verts.tolist(), faces.tolist())
    normals = np.zeros_like(verts)
    flat = np.cross(verts[faces[:, 1]] - verts[faces[:, 0]], verts[faces[:, 2]] - verts[faces[:, 0]])
    for k in range(3):
        np.add.at(normals, faces[:, k], flat)
    normals /= np.linalg.norm(normals, axis=1, keepdims=True).clip(1e-12)
    ways = [Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))) for e in np.radians((0, -50, -25, 35, 65)) for a in np.linspace(0, 2 * math.pi, 12, False) + e]
    hidden = np.zeros(len(verts), bool)
    for i in np.flatnonzero(verts[:, 2] < top):
        start, normal = Vector(verts[i] + normals[i] * 0.004), Vector(normals[i])
        hidden[i] = all(way @ normal <= 0 or tree.ray_cast(start, way, 2.0)[0] is not None for way in ways)
    faces = faces[~hidden[faces].all(1)]
    # No crumbs.
    _, piece = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(faces) * 2), (faces[:, [0, 1]].ravel(), faces[:, [1, 2]].ravel())), (len(verts),) * 2))
    faces = faces[np.bincount(piece[faces[:, 0]], minlength=len(verts))[piece[faces[:, 0]]] > 400]
    kept, faces = np.unique(faces, return_inverse=True)
    return verts[kept], faces.reshape(-1, 3)


def smooth(verts, faces, rounds=6):
    """Irons out the steps between plates and rings, which the pictures show anyway, without shrinking the body."""
    edges = np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    mean = sparse.coo_matrix((np.ones(len(edges) * 2), (np.r_[edges[:, 0], edges[:, 1]], np.r_[edges[:, 1], edges[:, 0]])), (len(verts),) * 2).tocsr()
    mean = sparse.diags(1 / np.asarray(mean.sum(1)).ravel().clip(1)) @ mean
    for _ in range(rounds):
        for step in (0.5, -0.53):
            verts = verts + (mean @ verts - verts) * step
    return verts


def outward(verts, faces):
    a, b, c = (verts[faces[:, i]] for i in range(3))
    return (a * np.cross(b, c)).sum()


def to_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts.tolist(), [], faces.tolist())
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def thin(ob, count, fine=None):
    """Fewer triangles. `fine(places)` is 1 where detail matters most."""
    m = ob.modifiers.new("fewer", "DECIMATE")
    m.ratio = min(1.0, count / max(1, sum(len(p.vertices) - 2 for p in ob.data.polygons)))
    m.use_collapse_triangulate = True
    if fine is not None:
        group = ob.vertex_groups.new(name="fine")
        for i, w in enumerate(fine(coordinates(ob.data))):
            group.add([i], float(1 - w), "REPLACE")
        m.vertex_group, m.vertex_group_factor = "fine", FINE
    active(ob)
    bpy.ops.object.modifier_apply(modifier=m.name)
    ob.vertex_groups.clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode="OBJECT")


def charts(mesh, count, rounds=7):
    """Cuts a surface into `count` pieces that are each as flat as possible, and marks their borders as seams. Smart
    projection would leave thousands of specks on cloth, and no room to thin the mesh."""
    n = len(mesh.polygons)
    normal = np.empty(n * 3); mesh.polygons.foreach_get("normal", normal)
    area = np.empty(n); mesh.polygons.foreach_get("area", area)
    centre = np.empty(n * 3); mesh.polygons.foreach_get("center", centre)
    normal, centre = normal.reshape(-1, 3), centre.reshape(-1, 3)
    sides, by_edge = [[] for _ in range(n)], {}
    for p in mesh.polygons:
        for key in p.edge_keys:
            by_edge.setdefault(key, []).append(p.index)
    for pair in by_edge.values():
        for a in pair:
            sides[a] += [b for b in pair if b != a]
    for _ in range(4):
        normal = np.array([(normal[[i, *sides[i]]] * area[[i, *sides[i]], None]).sum(0) for i in range(n)])
        normal /= np.linalg.norm(normal, axis=1, keepdims=True).clip(1e-9)
    # Seeds far from each other, in place and direction.
    form = np.c_[centre, normal * 0.35]
    seeds, far = [int(np.argmax(centre[:, 2]))], np.full(n, np.inf)
    while len(seeds) < count:
        far = np.minimum(far, ((form - form[seeds[-1]]) ** 2).sum(1))
        seeds.append(int(np.argmax(far)))
    for turn in range(rounds):
        label = np.full(n, -1)
        facing = normal[seeds]
        queue = [(0.0, k, seed) for k, seed in enumerate(seeds)]
        heapq.heapify(queue)
        while queue:
            cost, k, face = heapq.heappop(queue)
            if label[face] >= 0:
                continue
            label[face] = k
            for other in sides[face]:
                if label[other] < 0:
                    bend = ((normal[other] - facing[k]) ** 2).sum()
                    heapq.heappush(queue, (cost * 0.1 + bend + 0.02 * np.linalg.norm(centre[other] - centre[seeds[k]]), k, other))
        # Pieces that no seed reached keep to themselves.
        for face in range(n):
            if label[face] < 0:
                label[face], stack = len(seeds), [face]
                while stack:
                    for other in sides[stack.pop()]:
                        if label[other] < 0:
                            label[other] = len(seeds); stack.append(other)
                seeds.append(face)
        if turn < rounds - 1:
            for k in range(len(seeds)):
                mine = np.flatnonzero(label == k)
                if len(mine):
                    mean = (normal[mine] * area[mine, None]).sum(0); mean /= np.linalg.norm(mean).clip(1e-9)
                    middle = np.average(centre[mine], axis=0, weights=area[mine])
                    seeds[k] = int(mine[np.argmin(((normal[mine] - mean) ** 2).sum(1) + 4 * ((centre[mine] - middle) ** 2).sum(1))])
    for edge in mesh.edges:
        pair = by_edge[edge.key]
        edge.use_seam = bool(len(pair) != 2 or label[pair[0]] != label[pair[1]])
    return len(set(label))


def as_one(objects):
    """Joins details, which Blender searches one by one for every dot of a picture."""
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objects:
        ob.hide_viewport = False
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.convert(target="MESH")
    if len(objects) > 1:
        bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def unwrap(ob, count):
    """Lays a surface out flat; hard things are cut where they have edges, soft ones into charts."""
    if count:
        charts(ob.data, count)
    active(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    if count:
        bpy.ops.uv.unwrap(method="ANGLE_BASED", fill_holes=True, margin=0.0)
    else:
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(ob.data.loops) * 2); ob.data.uv_layers.active.data.foreach_get("uv", uv)
    ob.data.uv_layers.active.name = "atlas"
    return uv


def pack(ob):
    active(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def enlarge_face(ob, head, share):
    """More of the picture for the face: its islands are scaled up before packing."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data)
    uv = bm.loops.layers.uv.active
    done = set()
    for face in bm.faces:
        if face.index in done:
            continue
        island, stack = [], [face]
        done.add(face.index)
        while stack:
            f = stack.pop(); island.append(f)
            for loop in f.loops:
                for other in loop.edge.link_faces:
                    if other.index in done:
                        continue
                    twin = next(l for l in other.loops if l.edge == loop.edge)
                    if (loop[uv].uv - twin.link_loop_next[uv].uv).length < 1e-5 and (loop.link_loop_next[uv].uv - twin[uv].uv).length < 1e-5:
                        done.add(other.index); stack.append(other)
        centre = sum((f.calc_center_median() for f in island), head * 0) / len(island)
        if (centre - head).length < 0.17:
            for f in island:
                for loop in f.loops:
                    loop[uv].uv *= share
    bm.to_mesh(ob.data); bm.free()
    active(ob)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


class Painter:
    """Bakes what the materials of the detailed objects look like onto the light mesh."""

    def __init__(self, details):
        self.details = details
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.use_denoising = False
        self.materials = {m for ob in details for m in ob.data.materials if m}
        # The light mesh lies over the detailed one. Dirt in folds must not take all of it for one fold.
        for m in self.materials:
            for node in m.node_tree.nodes:
                if node.type == "AMBIENT_OCCLUSION":
                    node.only_local = True

    def emit(self, pick):
        """Makes every material show `pick(principled shader, tree, name)` as light."""
        for m in self.materials:
            tree = m.node_tree
            shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
            light = tree.nodes.get("bake") or tree.nodes.new("ShaderNodeEmission")
            light.name = "bake"
            for link in list(light.inputs[0].links):
                tree.links.remove(link)
            pick(shader, tree, light.inputs[0], m.name)
            result = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
            tree.links.new(light.outputs[0], result.inputs["Surface"])

    def restore(self):
        for m in self.materials:
            tree = m.node_tree
            shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
            tree.links.new(shader.outputs[0], next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])

    def bake(self, pairs, kind, samples):
        """`pairs` are (light object, its detailed objects), all into one picture."""
        scene = bpy.context.scene
        scene.cycles.samples = samples
        picture = bpy.data.images.new("bake", SIZE, SIZE, alpha=True, float_buffer=True)
        picture.colorspace_settings.name = "Non-Color"
        picture.generated_color = (0, 0, 0, 0)
        for light, details in pairs:
            material = bpy.data.materials.new("target")
            material.use_nodes = True
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = picture
            material.node_tree.nodes.active = node
            light.data.materials.clear(); light.data.materials.append(material)
            bpy.ops.object.select_all(action="DESELECT")
            for ob in self.details:
                ob.hide_render = ob not in details
            for ob in details:
                ob.select_set(True)
            light.select_set(True)
            light.hide_render = False
            bpy.context.view_layer.objects.active = light
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.014, max_ray_distance=0.045, normal_space="OBJECT", use_clear=False, margin=10, margin_type="EXTEND")
            light.hide_render = True
        out = np.empty(SIZE * SIZE * 4, np.float32); picture.pixels.foreach_get(out)
        bpy.data.images.remove(picture)
        return out.reshape(SIZE, SIZE, 4)[::-1]


def copy_input(socket):
    def pick(shader, tree, target, name):
        source = shader.inputs["Emission Color" if socket == "Base Color" and glows(shader) else socket]
        if source.links:
            tree.links.new(source.links[0].from_socket, target)
        else:
            value = source.default_value
            target.default_value = value if hasattr(value, "__len__") else (value, value, value, 1)
    return pick


def surface(shader, tree, target, name):
    """Roughness, metal and whether it wears the team's colour, in one picture."""
    pack = tree.nodes.new("ShaderNodeCombineColor")
    for i, socket in enumerate(("Roughness", "Metallic")):
        source = shader.inputs[socket]
        if source.links:
            tree.links.new(source.links[0].from_socket, pack.inputs[i])
        else:
            pack.inputs[i].default_value = source.default_value
    pack.inputs[2].default_value = 1.0 if name.split(".")[0] in TEAM else 0.0
    tree.links.new(pack.outputs[0], target)


def shaded(shader, tree, target, name):
    """How much of the sky reaches the spot."""
    sky = tree.nodes.new("ShaderNodeAmbientOcclusion")
    sky.only_local, sky.samples = True, 16
    sky.inputs["Distance"].default_value = 0.35
    tree.links.new(sky.outputs["AO"], target)


def burning(shader, tree, target, name):
    target.default_value = (1, 1, 1, 1) if glows(shader) else (0, 0, 0, 1)


def glows(shader):
    return shader.inputs["Emission Strength"].default_value > 0


def encode(linear):
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.clip(linear, 0, None) ** (1 / 2.4) - 0.055)


def transfer(places, cloud):
    """Bone weights of the nearest part of the detailed surface: the four strongest, in 255ths."""
    points, corners, share = cloud.sample(0.008)
    _, at = cKDTree(points).query(places, k=4, workers=-1)
    weights = (cloud.weights[corners[at]] * share[at][..., None]).sum(2).mean(1)
    weights = np.pad(weights, ((0, 0), (0, max(0, 4 - weights.shape[1]))))
    order = np.argsort(-weights, 1)[:, :4]
    top = np.take_along_axis(weights, order, 1)
    top /= top.sum(1, keepdims=True)
    whole = np.round(top * 255).astype(int)
    whole[:, 0] += 255 - whole.sum(1)
    return order, whole


def fists(rig, skeleton, grip):
    """Everything at rest but the fingers, which hold what they hold."""
    turns = np.tile(np.eye(3), (1, len(skeleton.names), 1, 1))
    for i, name in enumerate(skeleton.names):
        if name.startswith(FINGERS):
            turns[0, i] = grip[skeleton.index["hand" + name[-2:]]].T @ grip[i]
    motion.put(rig, motion.Clip(skeleton, turns, skeleton.head("pelvis")[None].copy()), 0)


def hair_to_mesh(ob):
    """Hairs are curves; baking wants triangles, of fewer and wider hairs."""
    brow = ob.name.endswith(".brows")
    steps = len(ob.data.points) // len(ob.data.curves)
    co = np.empty(len(ob.data.points) * 3, np.float32); ob.data.points.foreach_get("position", co)
    co = co.reshape(-1, steps, 3)[::1 if brow else 3, [0, steps // 2, -1]]
    side = np.cross(co[:, 2] - co[:, 0], [0.3, 0.9, 0.2]); side /= np.linalg.norm(side, axis=1, keepdims=True).clip(1e-6)
    wide = side[:, None] * np.array([0.0011, 0.001, 0.0004])[None, :, None] * (0.5 if brow else 1)
    verts = np.stack([co - wide, co + wide], 2).reshape(-1, 3)
    faces = [(b + 2 * i, b + 2 * i + 1, b + 2 * i + 3, b + 2 * i + 2) for b in range(0, len(verts), 6) for i in range(2)]
    made = to_object(f"{ob.name}.mesh", verts, np.array(faces))
    made.parent, made.parent_type, made.parent_bone = ob.parent, "BONE", ob.parent_bone
    bpy.context.view_layer.update()
    made.matrix_world = ob.matrix_world.copy()
    color = tuple(ob.data.materials[0].node_tree.nodes["Color Ramp"].color_ramp.elements[1].color)[:3]
    from fabric import plain
    made.data.materials.append(plain("beard", color, 0.6))
    bpy.data.objects.remove(ob)
    return made


def bake(folder, out, name, triangles=5200):
    global SIZE
    start = time.time()
    # Birds are never more than a few dozen pixels high.
    bird = name.removesuffix("_b") in clips.BIRDS
    SIZE = 512 if bird else 1024
    bpy.ops.wm.open_mainfile(filepath=str(folder / f"{name}.blend"))
    for ob in list(bpy.data.objects):
        if ob.type in ("LIGHT", "CAMERA") or ob.name == "floor":
            bpy.data.objects.remove(ob)
    saved = np.load(folder / f"{name}.npz")
    rigs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    for ob in bpy.data.objects:
        ob.hide_render = False
    mount = next((r for r in rigs if "Root" not in r.data.bones), None)
    person = next((r for r in rigs if r is not mount), None)
    if person:
        if mount:
            person.matrix_world.identity()
        skeleton = motion.Skeleton(person)
        fists(person, skeleton, saved["seat" if mount else "work" if "work" in saved else "stand"])
    for ob in list(bpy.data.objects):
        if ob.type == "CURVES":
            hair_to_mesh(ob)
        elif ob.name.endswith(".eyelashes"):
            bpy.data.objects.remove(ob)
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    wicks = [np.mean([o.matrix_world @ v.co for v in o.data.vertices], 0) for o in meshes if o.name.startswith("wick")]
    hard = [o for o in meshes if o.get("gear") in ("held", "tool", "shield")]
    sides = [("", person, [o for o in meshes if o.find_armature() is person or o.parent is person])] if person else []
    if mount:
        sides.append(("m:", mount, [o for o in meshes if o.find_armature() is mount]))
    pairs, clouds, cuts = [], [], []
    for prefix, rig, objects in sides:
        soft = [o for o in objects if o not in hard and not (o.name.startswith("rein"))]
        cloud = Cloud(soft, prefix)
        verts, faces = wrap(cloud)
        if rig is person and not mount:
            verts, faces = seen(verts, faces, skeleton.head("thigh_l")[2])
        light = to_object(f"light{prefix}", verts, faces)
        skull = motion.Skeleton(rig).head("head")
        thin(light, triangles if not prefix else 1500 if bird else 4200, lambda co: np.exp(-(np.linalg.norm(co - skull, axis=1) / 0.25) ** 2))
        pairs.append((light, soft)); clouds.append(cloud); cuts.append(46)
        for kind, count in (("held", 520), ("tool", 200), ("shield", 260), (None, 120)):
            part = [o for o in objects if (o.get("gear") == kind and o in hard) or (kind is None and o.name.startswith("rein"))]
            if part:
                cloud = Cloud(part, prefix)
                light = to_object(f"hard{prefix}{kind}", cloud.verts, cloud.tris)
                thin(light, count)
                pairs.append((light, part)); clouds.append(cloud); cuts.append(0)
    print("##", name, "light", [len(l.data.polygons) for l, _ in pairs], round(time.time() - start, 1), flush=True)
    # One picture for all of them.
    pairs = [(light, [as_one(details)]) for light, details in pairs]
    painter = Painter([ob for _, details in pairs for ob in details])
    counts = [len(l.data.polygons) for l, _ in pairs]
    layout = [unwrap(light, cut) for (light, _), cut in zip(pairs, cuts)]
    whole = joined_light(pairs)
    whole.data.uv_layers.new(name="atlas").data.foreach_set("uv", np.concatenate(layout))
    pack(whole)
    if person:
        enlarge_face(whole, person.matrix_world @ person.data.bones["head"].tail_local, 1.7)
    split_uvs(whole, pairs, counts)
    for p in whole.data.polygons:
        p.use_smooth = True
    painter.emit(copy_input("Base Color"))
    color = painter.bake(pairs, "EMIT", 4)
    painter.emit(surface)
    parts = painter.bake(pairs, "EMIT", 2)
    lit = any(glows(next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")) for m in painter.materials)
    if lit:
        painter.emit(burning)
        parts = np.dstack([parts[..., :3], painter.bake(pairs, "EMIT", 1)[..., 0]])
    else:
        parts = parts[..., :3]
    painter.emit(shaded)
    shade = painter.bake(pairs, "EMIT", 3)
    painter.restore()
    normal = painter.bake(pairs, "NORMAL", 2)
    print("##", name, "painted", round(time.time() - start, 1), flush=True)
    out.mkdir(parents=True, exist_ok=True)
    pictures(out, name, color, parts, normal, shade)
    write(out, name, pairs, clouds, clips.of(name, person, mount, saved), wicks)
    print("##", name, "done", round(time.time() - start, 1), flush=True)


def joined_light(pairs):
    verts, faces, base = [], [], 0
    for light, _ in pairs:
        verts.append(coordinates(light.data))
        faces.append(np.array([p.vertices for p in light.data.polygons]) + base)
        base += len(verts[-1])
    return to_object("whole", np.vstack(verts), np.vstack(faces))


def split_uvs(whole, pairs, counts):
    """The shared layout, back onto each part."""
    uv = np.empty(len(whole.data.loops) * 2); whole.data.uv_layers.active.data.foreach_get("uv", uv)
    at = 0
    for (light, _), count in zip(pairs, counts):
        light.data.uv_layers["atlas"].data.foreach_set("uv", uv[at * 6:(at + count) * 6])
        at += count
        for p in light.data.polygons:
            p.use_smooth = True


def pictures(out, name, color, parts, normal, shade):
    rgb = np.clip(color[..., :3], 0, 1)
    dark = np.clip(shade[..., :1], 0, 1)
    dark = ndimage.gaussian_filter(dark, (1.2, 1.2, 0))
    # Borders and dust on team cloth keep their own color.
    team = np.clip(parts[..., 2], 0, 1) * np.clip((0.5 - rgb[..., 1] / rgb[..., 0].clip(1e-4)) / 0.2, 0, 1)
    # The studio has lamps for dark wool and leather, the game only its sun: dark things are made lighter.
    flat = encode(1.1 * (rgb * (0.4 + 0.6 * dark)) ** 0.75)
    # What gives light is where the picture is see-through.
    mapped = np.dstack([np.clip(parts[..., 0], 0, 1), np.clip(parts[..., 1], 0, 1), team, *([1 - parts[..., 3]] if parts.shape[2] > 3 else [])])
    for kind, data, quality in (("color", flat, 84), ("surface", mapped, 80), ("normal", np.stack([normal[..., 0], normal[..., 2], 1 - normal[..., 1]], -1), 86)):
        small = data if kind == "color" else data.reshape(SIZE // 2, 2, SIZE // 2, 2, -1).mean((1, 3))
        Image.fromarray((np.clip(small, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out / f"{name}.{kind}.webp", quality=quality, method=6, exact=True)


def write(out, name, pairs, clouds, moves, wicks):
    """Mesh, weights and movements in one file: length of the JSON header, the header, then the numbers it points at."""
    bones = list(moves["bones"])
    levels, vertices, indices = [], [], []
    first = 0
    for share in LEVELS:
        faces_all, start = [], first
        for (light, _), cloud in zip(pairs, clouds):
            copy = light.copy(); copy.data = light.data.copy()
            bpy.context.scene.collection.objects.link(copy)
            if share < 1:
                thin(copy, max(12, len(light.data.polygons) * share))
            mesh = copy.data
            co = coordinates(mesh)
            loops = np.empty(len(mesh.loops), dtype=int); mesh.loops.foreach_get("vertex_index", loops)
            uv = np.empty(len(mesh.loops) * 2); mesh.uv_layers["atlas"].data.foreach_get("uv", uv)
            uv = np.round(uv.reshape(-1, 2) * 65535).astype(int).clip(0, 65535)
            # A vertex per place and picture coordinate.
            keys, back = np.unique(np.c_[loops, uv], axis=0, return_inverse=True)
            order, strength = transfer(co, cloud)
            names = [bones.index(b) for b in cloud.bones] + [0] * 4
            order = np.array(names)[order]
            block = np.zeros(len(keys), dtype=[("p", "<i2", 4), ("uv", "<u2", 2), ("b", "u1", 4), ("w", "u1", 4)])
            block["p"][:, :3] = np.round(to_game(co[keys[:, 0]]) * 8192).clip(-32767, 32767)
            block["uv"] = np.c_[keys[:, 1], 65535 - keys[:, 2]]
            block["b"], block["w"] = order[keys[:, 0]], strength[keys[:, 0]]
            vertices.append(block)
            faces_all.append(back.reshape(-1, 3) + first - start)
            first += len(keys)
            bpy.data.objects.remove(copy)
        faces_all = np.vstack(faces_all)
        levels.append({"vertices": [start, first - start], "indices": [sum(len(i) for i in indices), faces_all.size]})
        indices.append(faces_all.ravel().astype("<u2"))
    body, header = b"", {"bones": len(bones), "levels": levels, "clips": moves["clips"], "height": moves["height"]}
    for at in wicks:
        header["wick"] = {"bone": bones.index("held_r"), "at": [round(float(c), 4) for c in to_game(at)]}
    for key, data in (("vertices", np.concatenate(vertices).tobytes()), ("indices", np.concatenate(indices).tobytes()), ("poses", moves["poses"].astype("<f2").tobytes())):
        header[key] = [len(body), len(data)]
        body += data + b"\0" * (-len(data) % 4)
    text = json.dumps(header, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    (out / f"{name}.fig").write_bytes(struct.pack("<I", len(text)) + text + body)


def to_game(co):
    """Blender's Z up, facing -Y, to the game's Y up, facing +Z."""
    return np.stack([co[..., 0], co[..., 2], -co[..., 1]], -1)


if __name__ == "__main__":
    for each in sys.argv[3:]:
        bake(Path(sys.argv[1]), Path(sys.argv[2]), each)
