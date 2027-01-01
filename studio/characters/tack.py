"""Saddles, bridles and cloths for horses and camels. Points are (x, forward, up), as in animal.py."""
import math

import numpy as np
from mathutils import Vector

from animal import ABOVE, ALONG, dress, on_head, out, stiff
from cloth import attribute, finish, new_object, piping, relax, smoothstep, weave
from gear import sweep
from headgear import ball
from people import coordinates

# A strap round a horse's head lies in a plane that also cuts its neck and chest. Only skin this near counts.
HEAD = 0.17


class Mount:
    """An animal to put things on."""

    def __init__(self, rig, body, flesh, tree):
        self.rig, self.body, self.flesh, self.tree = rig, body, flesh, tree
        self.skin = out(coordinates(body.data))

    def put(self, ob):
        """Binds something that lies on the skin."""
        return dress(ob, self.rig, self.flesh.weights(out(coordinates(ob.data)), 0.05))

    def top(self, f):
        return self.tree.ray_cast(Vector((0, -f, 4)), Vector((0, 0, -1)))[0].z

    def half(self, f, zs, gap):
        """How far the left side reaches at heights from top to bottom, as cloth over it would hang."""
        reach = []
        for z in zs:
            hit = self.tree.ray_cast(Vector((1.2, -f, z)), Vector((-1, 0, 0)))
            reach.append(hit[0].x + gap if hit[0] and hit[0].x > 0 else 0.0)
        return np.maximum.accumulate(reach)


def strap(mount, origin, normal, material, wide=0.026, gap=0.006, arc=(0, 360), zero=(0, 0, 1), thick=0.004, sag=0.0, near_=0.75):
    """A band where a plane cuts the body. Angles count from the direction `zero` towards the left side."""
    normal = np.array(normal, float) / np.linalg.norm(normal)
    up = np.array(zero, float) - normal * (np.array(zero, float) @ normal); up /= np.linalg.norm(up)
    left = np.array([1.0, 0, 0])
    origin = np.array(origin, float)
    near = mount.skin[np.abs((mount.skin - origin) @ normal) < 0.011] - origin
    near = near[np.linalg.norm(near, axis=1) < near_]
    flat = np.stack([near @ left, near @ up], 1)
    whole = arc[1] - arc[0] >= 360
    n = 90 if whole else 60
    angles = np.radians(np.linspace(*arc, n, endpoint=not whole))
    way = np.stack([np.sin(angles), np.cos(angles)], 1)
    reach = (flat @ way.T).max(0)
    for _ in range(2):
        reach = (np.roll(reach, 1) + reach * 2 + np.roll(reach, -1)) / 4 if whole else np.r_[reach[0], (reach[:-2] + reach[1:-1] * 2 + reach[2:]) / 4, reach[-1]]
    reach = reach + gap + sag * np.exp(-((np.abs(angles) - math.pi) / 0.9) ** 2)
    middle = origin + left * (way[:, 0] * reach)[:, None] + up * (way[:, 1] * reach)[:, None]
    verts = np.vstack([middle - normal * wide / 2, middle + normal * wide / 2])
    last = n if whole else n - 1
    band = new_object("strap", out(verts), [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(last)])
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(middle, axis=0), axis=1))]
    weave(band, np.tile(along, 2), np.repeat([0, wide], n))
    attribute(band, "edge", np.full(2 * n, 2.0))
    return mount.put(finish(band, material, thick)), middle


def tassels(mount, line, every, material, cord, long=0.11):
    """Hang from a strap."""
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    made = []
    for s in np.arange(every / 2, along[-1], every):
        p = np.array([np.interp(s, along, line[:, i]) for i in range(3)])
        side = np.array([p[0], 0, 0]) * 0.03
        made.append(finish(sweep("tassel", out([p + side, p + side * 1.5 - [0, 0, long * 0.3], p + side * 1.5 - [0, 0, long * 0.45], p + side * 1.5 - [0, 0, long]]), [0.003, 0.006, 0.013, 0.017], 8), material, 0))
        made.append(ball(out(p + side * 1.5 - [0, 0, long * 0.32]), 0.0105, cord, 8))
    return [mount.put(m) for m in made]


def saddlecloth(mount, material, front=0.3, rear=-0.44, low=0.98, gap=0.012, trim=0.06, edge=None, name="saddlecloth", hem=None, folds_=0.0, seed=1):
    """Hangs over the back to `low` on both sides. `hem(f)` may change the lower edge along the body."""
    rows, cols = 46, 40
    fs, half = np.linspace(front, rear, cols), np.zeros((cols, rows, 3))
    rng = np.random.default_rng(seed)
    for c, f in enumerate(fs):
        top, end = mount.top(f) + gap, hem(f) if hem else low
        zs = np.linspace(top - 0.004, end, 90)
        reach = mount.half(f, zs, gap)
        path = np.stack([np.r_[0, reach], np.r_[top, zs]], 1)
        step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        want = np.linspace(0, step[-1], rows)
        half[c, :, 0], half[c, :, 1], half[c, :, 2] = np.interp(want, step, path[:, 0]), f, np.interp(want, step, path[:, 1])
    for _ in range(4):
        half[1:-1] = (half[:-2] + half[1:-1] * 2 + half[2:]) / 4
        half[:, 1:-1] = (half[:, :-2] + half[:, 1:-1] * 2 + half[:, 2:]) / 4
    if folds_:
        depth = np.linspace(0, 1, rows)[None, :]
        for k in range(9):
            at, wide = rng.uniform(rear, front), rng.uniform(0.05, 0.09)
            half[:, :, 0] += folds_ * np.exp(-(((fs - at)[:, None] + depth * rng.uniform(-0.1, 0.1)) / wide) ** 2) * smoothstep(0.35, 1.0, depth)
    grid = np.concatenate([half[:, :0:-1] * [-1, 1, 1], half], 1)
    n = grid.shape[1]
    made = new_object(name, out(grid.reshape(-1, 3)), [(c * n + i, c * n + i + 1, (c + 1) * n + i + 1, (c + 1) * n + i) for c in range(cols - 1) for i in range(n - 1)])
    down = np.cumsum(np.linalg.norm(np.diff(grid, axis=1, prepend=grid[:, :1]), axis=2), 1)
    u, v = np.repeat(fs, n), down.ravel()
    weave(made, v, u)
    sides = np.minimum(down, down[:, -1:] - down).ravel()
    ends = np.minimum(front - u, u - rear)
    attribute(made, "edge", np.minimum(sides, ends) / trim if trim else np.full(len(u), 2.0))
    extra = [mount.put(piping(made, edge or material, 0.004))]
    return [mount.put(finish(made, material, 0.004)), *extra]


def saddle(mount, leather, metal, at=0.04, gap=0.03):
    """High in front and behind, as made for men who stand in their stirrups and shoot."""
    rows, cols, verts = 34, 29, []
    for i in range(rows):
        t = i / (rows - 1)
        f = at + 0.235 - 0.47 * t
        rise = 0.035 + 0.15 * math.exp(-(t / 0.13) ** 2) + 0.12 * math.exp(-((1 - t) / 0.16) ** 2)
        wide = 0.17 + 0.05 * math.sin(math.pi * t) - 0.06 * math.exp(-(t / 0.1) ** 2)
        top = mount.top(f) + gap
        zs = np.linspace(top, top - 0.3, 60)
        reach = mount.half(f, zs, gap + 0.008)
        for j in range(cols):
            u = (j / (cols - 1) - 0.5) * 2
            x = abs(u) * wide
            base = np.interp(x, reach, zs) if reach[-1] > x else zs[-1]
            z = min(base, top) + rise * (1 - abs(u) ** 2.2)
            verts.append((math.copysign(x, u) if u else 0, f - 0.03 * math.exp(-((1 - t) / 0.12) ** 2) * (1 - u * u), z))
    seat = new_object("saddle", out(verts), [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    relax(seat, 3)
    made = [piping(seat, metal, 0.006, 8), finish(seat, leather, 0.016)]
    made.append(ball(out((0, at + 0.235, mount.top(at + 0.235) + gap + 0.2)), 0.021, metal, 12))
    return [stiff(m, mount.rig, "spine") for m in made]


def stirrup(mount, leather, metal, foot, side, at=0.1):
    """From the saddle's flank to under the sole at `foot`."""
    k = 1 if side == "l" else -1
    z = mount.top(at) - 0.14
    start = np.array([k * (mount.half(at, [z], 0.03)[0]), at, z])
    foot = np.array(foot, float)
    head = foot + [0, 0, 0.13]
    made = [finish(sweep("leather", out([start, (start + head) / 2 + [k * 0.012, 0, 0], head]), [0.011] * 3, 8, 0.4), leather, 0)]
    ring = [(0, 0.13), (0.028, 0.11), (0.05, 0.05), (0.058, 0.0), (-0.058, 0.0), (-0.05, 0.05), (-0.028, 0.11), (0, 0.13)]
    made.append(finish(sweep("stirrup", out([foot + [x, 0, z] for x, z in ring]), [0.0055] * 8, 8), metal, 0))
    plate = [foot + [x, f, 0.0] for f in (-0.045, 0.045) for x in (-0.056, 0.056)]
    made.append(finish(new_object("tread", out(plate), [(0, 1, 3, 2)]), metal, 0.006, smooth=False))
    return [stiff(m, mount.rig, "spine") for m in made]


def rein_weights(far):
    """A rein follows the neck it lies along, from the bit (0) to the hand (1)."""
    knots = {"head": 0.0, "neck_2": 0.25, "neck_1": 0.55, "spine": 0.9}
    at = list(knots.values())
    return {bone: np.interp(far, at, np.eye(4)[i]) for i, bone in enumerate(knots)}


def bridle(mount, leather, metal, tassel=None, cord=None, reins=None):
    """`reins` is where the hand is, if somebody rides."""
    made, head = [], lambda x, a, v: on_head(x, a, v)
    nose, round_it = strap(mount, head(0, 0.41, -0.03), ALONG, leather, 0.022, 0.005, zero=ABOVE, near_=HEAD)
    throat, _ = strap(mount, head(0, 0.06, -0.06), ALONG * 0.95 - ABOVE * 0.3, leather, 0.018, 0.006, zero=ABOVE, near_=HEAD)
    brow, line = strap(mount, head(0, 0.085, -0.02), ALONG, leather, 0.024, 0.006, (-78, 78), zero=ABOVE, near_=HEAD)
    made += [nose, throat, brow]
    for k in (1, -1):
        cheek = [head(k * 0.072, 0.07, -0.02), head(k * 0.091, 0.2, -0.045), head(k * 0.071, 0.33, -0.05), head(k * 0.056, 0.47, -0.058)]
        path = []
        for p, q in zip(cheek, cheek[1:]):
            path += [p + (q - p) * t for t in np.linspace(0, 1, 8, endpoint=False)]
        path.append(cheek[-1])
        snug = []
        for p in path:
            hit = mount.tree.find_nearest(Vector(out(p)))
            snug.append(np.array(hit[0] + hit[1] * 0.006))
        made.append(finish(sweep("cheek strap", snug, [0.0095] * len(snug), 6, 0.5), leather, 0))
        bit = head(k * 0.062, 0.49, -0.062)
        made.append(finish(sweep("bit", out([bit + [0, math.cos(a) * 0.024, math.sin(a) * 0.024] for a in np.linspace(0, 2 * math.pi, 17)]), [0.004] * 17, 6), metal, 0))
        made.append(ball(out(head(k * 0.079, 0.075, 0.0)), 0.015, metal, 12))
        if reins is not None:
            hand = np.array(reins, float)
            mid = (bit + hand) / 2 + [k * 0.045, 0, -0.06]
            curve = [(1 - t) ** 2 * bit + 2 * t * (1 - t) * mid + t * t * hand for t in np.linspace(0, 1, 24)]
            rein = finish(sweep("rein", out(curve), [0.006] * 24, 6, 0.5), leather, 0)
            far = np.linspace(0, 1, 24).repeat(6)
            made.append(dress(rein, mount.rig, rein_weights(far)))
    for m in made:
        if not m.parent:
            stiff(m, mount.rig, "head")
    if tassel:
        made += tassels(mount, line, 0.05, tassel, cord, 0.06)
        p = round_it[len(round_it) // 2]
        made.append(stiff(finish(sweep("beard tassel", out([p, p - [0, 0, 0.05], p - [0, 0, 0.09], p - [0, 0, 0.27]]), [0.005, 0.008, 0.024, 0.032], 10), tassel, 0), mount.rig, "head"))
    return made


def harness(mount, leather, tassel, cord, breast=True, rear=True, metal=None):
    """Breast collar and crupper, both with tassels."""
    made = []
    if breast:
        a, b = np.array([0, 0.24, mount.top(0.24)]), np.array([0, 0.72, 1.1])
        way = (b - a) / np.linalg.norm(b - a)
        band, line = strap(mount, (a + b) / 2, (0, -way[2], way[1]), leather, 0.034, 0.008, zero=-way)
        made.append(band)
        made += tassels(mount, line[18:73], 0.085, tassel, cord, 0.13)
        if metal:
            made.append(mount.put(ball(out(line[45] + [0, 0.012, 0]), 0.03, metal, 16)))
    if rear:
        a, b = np.array([0, -0.2, mount.top(-0.2)]), np.array([0, -0.8, 1.16])
        way = (b - a) / np.linalg.norm(b - a)
        band, line = strap(mount, (a + b) / 2, (0, -way[2], way[1]), leather, 0.03, 0.008, zero=-way)
        made.append(band)
        made += tassels(mount, line[18:73], 0.095, tassel, cord, 0.12)
    girth, _ = strap(mount, (0, 0.1, 1.15), (0, 1, 0), leather, 0.055, 0.008)
    return made + [girth]


def barding(mount, plate, lace, front=0.6, rear=-0.8, hem=lambda f: 0.8, wide=0.055, tall=0.085, gap=0.02, gape=(-0.3, 0.3)):
    """Laced plates over chest and hindquarters, open where the saddle sits (`gape`)."""
    step, verts, faces, laces, knots = tall * 0.68, [], [], [], []
    shape = np.array([(-0.47, 0.5), (0.47, 0.5), (0.47, -0.36), (0.3, -0.5), (-0.3, -0.5), (-0.47, -0.36)])
    for c, f in enumerate(np.arange(front, rear, -wide)):
        if gape[0] < f < gape[1]:
            continue
        top, end = mount.top(f) + gap, hem(f)
        zs = np.linspace(top - 0.004, end, 90)
        ahead, here = mount.half(f + 0.02, zs, gap), mount.half(f - 0.02, zs, gap)
        path = np.stack([np.r_[0, (ahead + here) / 2], np.r_[top, zs]], 1)
        turn = np.r_[0, (ahead - here) / 0.04]
        long = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
        for s in np.arange(tall * 0.5 + (c % 2) * step / 2, long[-1], step):
            p, q = (np.array([np.interp(v, long, path[:, i]) for i in (0, 1)]) for v in (s - 0.02, s + 0.02))
            down = np.array([q[0] - p[0], 0, q[1] - p[1]]); down /= np.linalg.norm(down)
            along = np.array([float(np.clip(np.interp(s, long, turn), -1.2, 1.2)), 1, 0]); along /= np.linalg.norm(along)
            face = np.cross(along, -down)
            if face[0] < 0 and p[0] > 0.02:
                face = -face
            middle = np.array([(p[0] + q[0]) / 2, f, (p[1] + q[1]) / 2])
            for k in (1, -1):
                flip = np.array([k, 1, 1])
                base = len(verts)
                for deep, size in ((0.0, 1.0), (0.004, 1.0), (0.007, 0.72)):
                    verts += [(middle + along * u * wide * size - down * v * tall * size + face * (deep + (0.5 - v) * 0.012)) * flip for u, v in shape]
                faces += [(base + i * 6 + j, base + i * 6 + (j + 1) % 6, base + (i + 1) * 6 + (j + 1) % 6, base + (i + 1) * 6 + j) for i in range(2) for j in range(6)] + [tuple(range(base + 12, base + 18))]
                for u in (-0.2, 0.2):
                    b = len(laces)
                    for v, d in ((0.5, 0.012), (0.2, 0.0135)):
                        laces += [(middle + along * (u * wide + e) - down * v * tall + face * d) * flip for e in (-0.0028, 0.0028)]
                    knots.append((b, b + 1, b + 3, b + 2))
    return [mount.put(finish(new_object("barding", out(verts), faces), plate, 0, smooth=False)), mount.put(finish(new_object("laces", out(laces), knots), lace, 0.0015, smooth=False))]


def chamfron(mount, metal, trim):
    """A plate over the horse's face, and bent lames along its neck."""
    rows, cols, verts = 26, 17, []
    for i in range(rows):
        t = i / (rows - 1)
        a = 0.03 + 0.47 * t
        wide = 0.085 - 0.04 * t
        for j in range(cols):
            x = (j / (cols - 1) - 0.5) * 2 * wide
            far = on_head(x, a, 0.4)
            # Beside the narrow nose a ray would go past the face and land on the chest.
            hit = mount.tree.ray_cast(Vector(out(far)), Vector(out(-ABOVE)), 0.46)
            p = out(np.array(hit[0] or mount.tree.find_nearest(Vector(out(on_head(x, a, -0.06))))[0]))
            verts.append(p + ABOVE * (0.012 + 0.012 * math.exp(-(x / 0.012) ** 2)))
    plate = new_object("chamfron", out(verts), [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols - 1)])
    relax(plate, 2)
    made = [stiff(piping(plate, trim, 0.0045), mount.rig, "head"), stiff(finish(plate, metal, 0.003), mount.rig, "head"), stiff(ball(out(on_head(0, 0.13, 0.095)), 0.022, trim, 14), mount.rig, "head")]
    low, high = np.array([0, 0.56, 1.45]), np.array([0, 0.97, 1.8])
    way = (high - low) / np.linalg.norm(high - low)
    for k in range(8):
        band, _ = strap(mount, low + (high - low) * k / 7, way, metal, 0.084, 0.02 - 0.001 * k, (-128, 128), zero=(0, -way[2], way[1]), thick=0.003, near_=0.25 - 0.015 * k)
        made.append(band)
    return made


def camel_tack(mount, leather, tassel, cord, hand):
    """Halter, one rein, a tasselled collar and a girth."""
    made = []
    nose, _ = strap(mount, (0, 1.82, 2.0), (0, 1, -0.1), cord, 0.024, 0.005)
    cheek, _ = strap(mount, (0, 1.6, 2.04), (0, 1, 0.35), cord, 0.024, 0.006)
    brow, line = strap(mount, (0, 1.72, 2.02), (0, 1, 0.15), cord, 0.02, 0.006, (-80, 80))
    made += [nose, cheek, brow] + tassels(mount, line, 0.05, tassel, cord, 0.07)
    for at, slope in ((0.86, 0.1), (1.0, 0.0)):
        ring, line = strap(mount, (0, at, 1.36), (0, 1, slope), tassel, 0.03, 0.012)
        made.append(ring)
        made += tassels(mount, line[20:72], 0.06, tassel, cord, 0.15)
    for f in (0.2, -0.3):
        made.append(strap(mount, (0, f, 1.5), (0, 1, 0), leather, 0.05, 0.024)[0])
    start, hand = np.array([0.055, 1.82, 1.94]), np.array(hand, float)
    mid = (start + hand) / 2 + [0.06, 0, -0.18]
    ts = np.linspace(0, 1, 28)
    rope = finish(sweep("rein", out([(1 - t) ** 2 * start + 2 * t * (1 - t) * mid + t * t * hand for t in ts]), [0.0065] * 28, 6), cord, 0)
    far = ts.repeat(6)
    made.append(dress(rope, mount.rig, rein_weights(far)))
    return made


def load(mount, sack, rug, cord, leather):
    """A merchant's goods: a bulging sack on each flank, a rolled carpet behind the saddle and a water skin."""
    made = []
    for side in (1, -1):
        for f, size in ((0.24, 0.84), (-0.27, 1.0)):
            high = mount.top(f) - 0.3
            reach = mount.half(f, np.linspace(mount.top(f), high - 0.3, 40), 0)[-1]
            rows, cols, verts = 26, 36, []
            for i in range(rows):
                t = i / (rows - 1)
                fat = math.sin(math.pi * min(1, 0.06 + 0.92 * t)) ** 0.42 * (0.82 + 0.3 * t)
                for j in range(cols):
                    a = 2 * math.pi * j / cols
                    dent = 1 + 0.05 * math.sin(a * 3 + f * 9 + t * 4) + 0.035 * math.sin(a * 7 + t * 11 + side)
                    verts.append((side * (reach + 0.14 * size) + 0.155 * size * fat * dent * math.cos(a), f + 0.215 * size * fat * dent * math.sin(a), high + 0.2 * size - 0.52 * size * t))
            faces = [(i * cols + j, i * cols + (j + 1) % cols, (i + 1) * cols + (j + 1) % cols, (i + 1) * cols + j) for i in range(rows - 1) for j in range(cols)] + [tuple(range(cols)), tuple(range((rows - 1) * cols, rows * cols))]
            bag = new_object("sack", out(verts), faces)
            weave(bag, np.array([v[1] for v in verts]), np.array([v[2] for v in verts]))
            attribute(bag, "edge", np.full(len(verts), 2.0))
            made.append(finish(bag, sack, 0))
            # Ropes that cut into the cloth.
            for t in (0.3, 0.68):
                i = int(t * (rows - 1))
                ring = np.array(verts[i * cols:(i + 1) * cols]); middle = ring.mean(0)
                made.append(finish(sweep("rope", out(middle + (ring - middle) * 1.015), [0.011] * cols, 6), cord, 0))
    top = mount.top(-0.52) + 0.1
    line = [(x, -0.52 + 0.01 * math.sin(x * 9), top) for x in np.linspace(-0.52, 0.52, 24)]
    roll = sweep("carpet", out(line), [0.105 + 0.006 * math.sin(k * 1.9) for k in range(24)], 20)
    co = coordinates(roll.data)
    weave(roll, co[:, 0], np.arctan2(co[:, 2] - top, co[:, 1]) * 0.1)
    attribute(roll, "edge", np.minimum(co[:, 0] + 0.52, 0.52 - co[:, 0]) / 0.08)
    made.append(finish(roll, rug, 0))
    for x in (-0.3, 0.3):
        ring = [(x, -0.52 + 0.113 * math.cos(a), top + 0.113 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 24)]
        made.append(finish(sweep("rope", out(ring), [0.009] * 24, 6), leather, 0))
    return [stiff(m, mount.rig, "spine") for m in made]
