"""Cloth on somebody who rides, or who stands with the arms down. It falls where they are, over legs, saddle and animal, and is
then taken back to the body that it was sewn on, whose arms are raised, so that the bones bring it to the same folds."""
import math

import bpy
import numpy as np
from mathutils import Matrix
from scipy import ndimage
from scipy.spatial import cKDTree

import pose
from people import coordinates, group_weights

STEP, REACH = 0.018, 0.12


class Solid:
    """How far every point of a box is from the nearest thing cloth can lie on; negative inside."""

    def __init__(self, shells, low, high):
        self.low = np.array(low, float)
        sizes = np.ceil((np.array(high) - self.low) / STEP).astype(int) + 1
        points = np.stack(np.meshgrid(*[np.arange(n) * STEP for n in sizes], indexing="ij"), -1).reshape(-1, 3) + self.low
        near = np.full(len(points), REACH)
        for (at, normal, apart), sheet in shells:
            close = np.flatnonzero(((points > at.min(0) - REACH) & (points < at.max(0) + REACH)).all(1))
            if not len(close):
                continue
            far, which = cKDTree(at).query(points[close], distance_upper_bound=REACH)
            hit = np.isfinite(far)
            close, far, which = close[hit], far[hit], which[hit]
            out = ((points[close] - at[which]) * normal[which]).sum(1)
            # Between the samples of a surface the height above it is the distance.
            far = np.maximum(np.abs(out), far - apart) * np.sign(out)
            if sheet:
                far = np.where(far < -0.04, REACH, far)
            near[close] = np.minimum(near[close], far)
        field = ndimage.gaussian_filter(near.reshape(sizes), 0.6)
        self.field = np.stack([field, *np.gradient(field, STEP)])

    def meet(self, points, gap):
        """How deep points are in it, and the way out."""
        place = (points.reshape(-1, 3) - self.low).T / STEP
        far, *way = (ndimage.map_coordinates(f, place, order=1, mode="nearest") for f in self.field)
        way = np.stack(way, -1)
        way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-6
        return np.clip(gap - far, 0, 0.02).reshape(points.shape[:-1]), way.reshape(points.shape)


def shell(ob, points, keep=None):
    """Samples of a closed surface: where, which way is out, and how far apart. `keep` names the points that count."""
    loops = np.empty(len(ob.data.loops), int)
    ob.data.loops.foreach_get("vertex_index", loops)
    begin, count = (np.empty(len(ob.data.polygons), int) for _ in range(2))
    ob.data.polygons.foreach_get("loop_start", begin)
    ob.data.polygons.foreach_get("loop_total", count)
    at, normal, widest, inside = [], [], [], 0
    for n in np.unique(count):
        corners = points[loops[begin[count == n][:, None] + np.arange(n)]]
        if keep is not None:
            corners = corners[keep[loops[begin[count == n][:, None] + np.arange(n)]].all(1)]
        middle = corners.mean(1)
        way = np.cross(corners, np.roll(corners, -1, 1)).sum(1)
        inside += (way * (middle - points.mean(0))).sum()
        way /= np.linalg.norm(way, axis=1, keepdims=True) + 1e-12
        # The middle of every face, and the middles between that and its corners.
        at += [middle, ((corners + middle[:, None]) / 2).reshape(-1, 3)]
        normal += [way, np.repeat(way, n, 0)]
        widest.append(np.linalg.norm(corners - middle[:, None], axis=2).max(1))
    # Mirrored parts are inside out, which nobody sees but the cloth.
    return np.concatenate(at), np.concatenate(normal) * np.sign(inside), float(np.quantile(np.concatenate(widest), 0.9)) / 2


ARMS = ("clavicle_", "upperarm_", "lowerarm_", "hand_", "thumb_", "index_", "middle_", "ring_", "pinky_")


def bare(body, arms):
    """Which points of the base mesh are skin, with or without the arms."""
    skin = group_weights(body, "body") > 0.5
    return skin if arms else skin & (group_weights(body, *(g.name for g in body.vertex_groups if g.name.startswith(ARMS))) < 0.2)


def outside_of(skin, garment):
    """Only the side of a garment that looks away from the body. Cloth has two, and between them it would be empty."""
    at, normal, apart = garment
    _, near = cKDTree(skin[0]).query(at)
    away = ((at - skin[0][near]) * normal).sum(1) > 0
    return at[away], normal[away], apart


def standing(body, garments, low, high, arms):
    """What cloth can lie on around somebody who stands as the clothes were sewn."""
    skin = shell(body, coordinates(body.data), bare(body, arms))
    return Solid([(skin, False), *((outside_of(skin, shell(ob, coordinates(ob.data))), True) for ob in garments)], low, high)


# Arms hanging, a little away from the body.
AT_EASE = {f"{bone}_{side}": (out * sign, ahead, -1) for side, sign in (("l", 1), ("r", -1)) for bone, out, ahead in (("upperarm", 0.26, 0.04), ("lowerarm", 0.1, -0.3))}


class Seat:
    def __init__(self, frame, directions, place=Matrix(), parts=()):
        self.frame, self.parts = frame, parts
        rig = frame.rig
        pose.strike(rig, directions)
        self.bones = {b.name: np.array(place @ rig.matrix_world @ b.matrix @ b.bone.matrix_local.inverted() @ rig.matrix_world.inverted()) for b in rig.pose.bones}
        self.thighs = {s: [np.array(place @ rig.matrix_world @ getattr(rig.pose.bones[f"thigh_{s}"], end)) for end in ("head", "tail")] for s in "lr"}
        pose.strike(rig, {})
        for b in rig.pose.bones:
            b.matrix_basis.identity()
        bpy.context.view_layer.update()

    def turns(self, weights):
        total = sum(weights.values())
        return sum((w / total)[:, None, None] * self.bones[b] for b, w in weights.items())

    def there(self, points, weights):
        m = self.turns(weights)
        return np.einsum("nij,nj->ni", m[:, :3, :3], points) + m[:, :3, 3]

    def back(self, points, weights):
        m = self.turns(weights)
        return np.linalg.solve(m[:, :3, :3], (points - m[:, :3, 3])[..., None])[..., 0]

    def worn(self, ob):
        """A garment as it sits in the saddle."""
        names = [g.name for g in ob.vertex_groups]
        weights = {b: np.zeros(len(ob.data.vertices)) for b in names if b in self.bones}
        for v in ob.data.vertices:
            for g in v.groups:
                if names[g.group] in weights:
                    weights[names[g.group]][v.index] = g.weight
        return shell(ob, self.there(coordinates(ob.data), weights), bare(ob, False) if ob is self.frame.body else None)

    def solid(self, low, high, sheets=True):
        """What cloth can lie on around the rider. `sheets` says that some of what is worn hangs free."""
        skin = self.worn(self.frame.body)
        worn = [(outside_of(skin, self.worn(ob)), sheets) for ob in self.frame.worn]
        return Solid([*((shell(ob, coordinates(ob.data)), False) for ob in self.parts), (skin, False), *worn], low, high)

    def weights(self, points):
        """Cloth on a thigh goes with it, the rest with the hips."""
        out = {}
        for s, (a, b) in self.thighs.items():
            share = np.clip((points - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
            far = np.linalg.norm(points - a - share[:, None] * (b - a), axis=1)
            out[f"thigh_{s}"] = np.clip((0.24 - far) / 0.12, 0, 1) * np.clip(share * 2.5, 0, 1) * 0.9
        both = np.maximum(out["thigh_l"] + out["thigh_r"], 1)
        out = {b: w / both for b, w in out.items()}
        return {"pelvis": 1 - out["thigh_l"] - out["thigh_r"], **out}


def laid(ring, rows, long, slope=32):
    """Cloth held up around the hips, before it is let go: rows of points outwards from the belt."""
    middle = ring.mean(0)
    way = ring - middle
    way[:, 2] = 0
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    s = np.linspace(0, long, rows)[:, None, None]
    return ring + way * s * math.cos(math.radians(slope)) - np.array([0, 0, 1]) * s * math.sin(math.radians(slope))
