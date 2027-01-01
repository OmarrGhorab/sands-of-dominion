"""Movement recorded from real people (CMU Graphics Lab Motion Capture Database), moved onto our skeleton.

A clip holds, per frame, the turn of every bone away from the rest pose. `hold` lays arms that carry something over a
walk, keeping a little of the walker's own swing."""
import math
from pathlib import Path

import numpy as np

FOLDER = Path(__file__).parent / "motion"
# Y up and facing +Z becomes Z up and facing -Y.
AXES = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
NAMES = {"pelvis": "Hips", "spine_01": "LowerBack", "spine_02": "Spine", "spine_03": "Spine1", "neck_01": "Neck", "head": "Head"}
for side, name in (("l", "Left"), ("r", "Right")):
    for ours, theirs in (("clavicle", "Shoulder"), ("upperarm", "Arm"), ("lowerarm", "ForeArm"), ("hand", "Hand"), ("thigh", "UpLeg"), ("calf", "Leg"), ("foot", "Foot"), ("ball", "ToeBase")):
        NAMES[f"{ours}_{side}"] = name + theirs
# Bones whose rest direction differs between the two skeletons.
ALIGNED = {f"{b}_{s}": f"{n}_{s}" for b, n in (("upperarm", "lowerarm"), ("lowerarm", "hand"), ("hand", "middle_01"), ("thigh", "calf"), ("calf", "foot")) for s in "lr"}


def turn(axis, angle):
    """Rotation matrices around X, Y or Z, for an array of angles in radians."""
    c, s, o, i = np.cos(angle), np.sin(angle), np.zeros_like(angle), np.ones_like(angle)
    rows = {"X": [[i, o, o], [o, c, -s], [o, s, c]], "Y": [[c, o, s], [o, i, o], [-s, o, c]], "Z": [[c, -s, o], [s, c, o], [o, o, i]]}[axis]
    return np.moveaxis(np.array(rows), (0, 1), (-2, -1))


def between(a, b):
    """The smallest rotation that takes one direction to another."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def to_quat(m):
    """(..., 3, 3) to (..., 4), w first."""
    m = np.asarray(m)
    w = np.sqrt(np.maximum(0, 1 + m[..., 0, 0] + m[..., 1, 1] + m[..., 2, 2])) / 2
    x = np.sqrt(np.maximum(0, 1 + m[..., 0, 0] - m[..., 1, 1] - m[..., 2, 2])) / 2
    y = np.sqrt(np.maximum(0, 1 - m[..., 0, 0] + m[..., 1, 1] - m[..., 2, 2])) / 2
    z = np.sqrt(np.maximum(0, 1 - m[..., 0, 0] - m[..., 1, 1] + m[..., 2, 2])) / 2
    x = np.copysign(x, m[..., 2, 1] - m[..., 1, 2])
    y = np.copysign(y, m[..., 0, 2] - m[..., 2, 0])
    z = np.copysign(z, m[..., 1, 0] - m[..., 0, 1])
    q = np.stack([w, x, y, z], -1)
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def to_matrix(q):
    w, x, y, z = np.moveaxis(q / np.linalg.norm(q, axis=-1, keepdims=True), -1, 0)
    rows = [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]]
    return np.moveaxis(np.array(rows), (0, 1), (-2, -1))


def mix(a, b, t):
    """Between two rotations; `t` may be an array over the leading axis."""
    p, q = to_quat(a), to_quat(b)
    q = np.where((p * q).sum(-1, keepdims=True) < 0, -q, q)
    t = np.asarray(t, float).reshape(np.shape(t) + (1,) * (p.ndim - np.ndim(t)))
    return to_matrix(p * (1 - t) + q * t)


class Recording:
    """One BVH file: names, offsets, and global rotations and hip places per frame, in our axes."""

    def __init__(self, name):
        text = next(FOLDER.rglob(f"{name}.bvh")).read_text()
        head, body = text.split("MOTION")
        self.names, self.parents, self.offsets, channels, stack = [], [], [], [], []
        for line in head.splitlines():
            word = line.split()
            if not word:
                continue
            if word[0] in ("ROOT", "JOINT"):
                self.names.append(word[1]); self.parents.append(stack[-1] if stack else -1); stack.append(len(self.names) - 1)
            elif word[0] == "End":
                stack.append(None)
            elif word[0] == "OFFSET" and stack[-1] is not None:
                self.offsets.append([float(v) for v in word[1:4]])
            elif word[0] == "CHANNELS":
                channels.append((stack[-1], word[2:]))
            elif word[0] == "}":
                stack.pop()
        lines = body.strip().splitlines()
        data = np.array([[float(v) for v in l.split()] for l in lines[2:] if l.strip()])
        self.offsets = np.array(self.offsets)
        frames = len(data)
        self.turns = np.tile(np.eye(3), (frames, len(self.names), 1, 1))
        self.places = np.zeros((frames, 3))
        column = 0
        for joint, kinds in channels:
            local = np.tile(np.eye(3), (frames, 1, 1))
            for kind in kinds:
                value = data[:, column]; column += 1
                if kind.endswith("position"):
                    self.places[:, "XYZ".index(kind[0])] = value
                else:
                    local = local @ turn(kind[0], np.radians(value))
            p = self.parents[joint]
            self.turns[:, joint] = local if p < 0 else self.turns[:, p] @ local
        self.index = {n: i for i, n in enumerate(self.names)}

    def joints(self, frame):
        """Places of all joints in one frame, in the file's axes."""
        out = np.zeros((len(self.names), 3))
        for j, p in enumerate(self.parents):
            out[j] = self.places[frame] if p < 0 else out[p] + self.turns[frame, p] @ self.offsets[j]
        return out


class Skeleton:
    """Rest places of our bones, as plain arrays."""

    def __init__(self, rig):
        self.names = [b.name for b in rig.data.bones]
        self.index = {n: i for i, n in enumerate(self.names)}
        self.parents = [self.index[b.parent.name] if b.parent else -1 for b in rig.data.bones]
        self.heads = np.array([rig.matrix_world @ b.head_local for b in rig.data.bones])
        self.tails = np.array([rig.matrix_world @ b.tail_local for b in rig.data.bones])
        self.rest = np.array([(rig.matrix_world @ b.matrix_local) for b in rig.data.bones])

    def head(self, name):
        return self.heads[self.index[name]]

    def leg(self):
        return np.linalg.norm(self.head("thigh_l") - self.head("calf_l")) + np.linalg.norm(self.head("calf_l") - self.head("foot_l"))


class Clip:
    """`turns` (frames, bones, 3, 3) away from rest, `hips` (frames, 3). `stride` is metres walked per loop."""

    def __init__(self, skeleton, turns, hips, rate=30.0, stride=0.0, loop=True):
        self.skeleton, self.turns, self.hips, self.rate, self.stride, self.loop = skeleton, turns, hips, rate, stride, loop

    def __len__(self):
        return len(self.turns)

    def heads(self):
        """Places of all bone heads, per frame."""
        s = self.skeleton
        out = np.zeros((len(self), len(s.names), 3))
        root = s.index["pelvis"]
        for i, p in enumerate(s.parents):
            if i == root:
                out[:, i] = self.hips
            elif p < 0:
                out[:, i] = s.heads[i]
            else:
                out[:, i] = out[:, p] + np.einsum("fij,j->fi", self.turns[:, p], s.heads[i] - s.heads[p])
        return out

    def matrices(self):
        """Skinning matrices (frames, bones, 4, 4): rest pose to pose."""
        s, heads = self.skeleton, self.heads()
        out = np.tile(np.eye(4), (len(self), len(s.names), 1, 1))
        out[..., :3, :3] = self.turns
        out[..., :3, 3] = heads - np.einsum("fbij,bj->fbi", self.turns, s.heads)
        return out

    def copy(self, **changes):
        made = Clip(self.skeleton, self.turns.copy(), self.hips.copy(), self.rate, self.stride, self.loop)
        for k, v in changes.items():
            setattr(made, k, v)
        return made


def fill(skeleton, turns):
    """Bones without a recording follow their parent."""
    known = {skeleton.index[n] for n in NAMES}
    for i, p in enumerate(skeleton.parents):
        if i not in known and p >= 0:
            turns[:, i] = turns[:, p]
    return turns


def retarget(recording, skeleton, start=1, end=None, rate=30.0, mirror=False):
    """A stretch of a recording on our bones, heading the way the character looks."""
    frames = np.arange(start, end or len(recording.turns), 120.0 / rate).astype(int)
    rest = recording.turns[0]
    tpose = recording.joints(0)
    turns = np.tile(np.eye(3), (len(frames), len(skeleton.names), 1, 1))
    follow = {"upperarm": "ForeArm", "lowerarm": "Hand", "hand": "HandIndex1", "thigh": "Leg", "calf": "Foot"}
    for ours, theirs in NAMES.items():
        j = recording.index[theirs]
        g = AXES @ (recording.turns[frames, j] @ rest[j].T) @ AXES.T
        if ours in ALIGNED:
            base, side = ours.rsplit("_", 1)
            child = recording.index[("Left" if side == "l" else "Right") + follow[base]]
            want = AXES @ (tpose[child] - tpose[j])
            have = skeleton.head(ALIGNED[ours]) - skeleton.head(ours)
            g = g @ between(have, want)
        turns[:, skeleton.index[ours]] = g
    theirs = np.linalg.norm(tpose[recording.index["LeftUpLeg"]] - tpose[recording.index["LeftLeg"]]) + np.linalg.norm(tpose[recording.index["LeftLeg"]] - tpose[recording.index["LeftFoot"]])
    hips = recording.places[frames] @ AXES.T * (skeleton.leg() / theirs)
    # Head the way the character looks: along the walk, or as the hips face when standing.
    way = hips[-1] - hips[0]
    if np.hypot(*way[:2]) < 0.6:
        way = (turns[:, skeleton.index["pelvis"]] @ np.array([0, -1.0, 0])).mean(0)
    spin = heading(way)
    turns, hips = spin @ turns, hips @ spin.T
    clip = level_feet(Clip(skeleton, fill(skeleton, turns), hips, rate))
    if mirror:
        clip = mirrored(clip)
    return ground(clip)


def heading(way):
    """The turn that makes a direction point along -Y."""
    return turn("Z", np.array(-math.pi / 2 - math.atan2(way[1], way[0])))


def level_feet(clip):
    """The recorded people stood with their markers a little askew. What a foot is tilted by while it carries weight, is
    taken out of the whole clip."""
    turns = clip.turns.copy()
    places = soles(clip)
    for f, side in enumerate("lr"):
        height = places[:, f, :, 2].mean(1)
        speed = np.linalg.norm(np.gradient(places[:, f].mean(1), axis=0), axis=1) * clip.rate
        flat = (speed < 0.25) & (height < np.quantile(height, 0.25) + 0.03)
        if flat.sum() < 3:
            flat = height <= np.quantile(height, 0.15)
        for part in ("foot", "ball"):
            i = clip.skeleton.index[f"{part}_{side}"]
            # Where the ground's normal points to, seen from the foot.
            normal = turns[flat, i][:, 2].mean(0)
            turns[:, i] = turns[:, i] @ between(np.array([0, 0, 1.0]), normal)
    return clip.copy(turns=turns)


def mirrored(clip):
    """Left becomes right."""
    flip = np.diag([-1.0, 1, 1])
    names = clip.skeleton.names
    other = [clip.skeleton.index[n[:-2] + ("_r" if n.endswith("_l") else "_l")] if n.endswith(("_l", "_r")) else i for i, n in enumerate(names)]
    return clip.copy(turns=flip @ clip.turns[:, other] @ flip, hips=clip.hips * [-1, 1, 1])


def soles(clip):
    """Lowest point of each foot per frame, from heel and toe of the rest pose."""
    s, m = clip.skeleton, clip.matrices()
    out = []
    for side in "lr":
        ankle, ball = s.index[f"foot_{side}"], s.index[f"ball_{side}"]
        heel = np.array([*(s.heads[ankle][:2] + [0, 0.045]), 0.0, 1.0])
        toe, tip = np.array([*s.heads[ball][:2], 0.0, 1.0]), np.array([*(s.heads[ball][:2] + [0, -0.07]), 0.0, 1.0])
        out.append(np.stack([m[:, ankle] @ heel, m[:, ankle] @ toe, m[:, ball] @ tip], 1)[..., :3])
    return np.stack(out, 1)  # frames, feet, points, xyz


def ground(clip):
    """Puts the standing foot on the ground in every frame, without jitter."""
    low = soles(clip)[..., 2].min((1, 2))
    wide = max(1, int(clip.rate * 0.08))
    kernel = np.hanning(2 * wide + 3)[1:-1]; kernel /= kernel.sum()
    smooth = np.convolve(np.pad(low, wide, mode="wrap" if clip.loop and clip.stride else "edge"), kernel, "valid")
    hips = clip.hips.copy()
    hips[:, 2] -= smooth
    return clip.copy(hips=hips)


def cycle(clip, shortest=0.8, longest=1.6):
    """Finds the smoothest loop in a walk or run, removes the way travelled, and closes the seam."""
    n, rate = len(clip), clip.rate
    pose = clip.turns[:, [clip.skeleton.index[b] for b in ("thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r", "pelvis", "spine_03", "upperarm_l", "upperarm_r")]].reshape(n, -1)
    speed = np.gradient(pose, axis=0) * rate * 0.12
    best = None
    for a in range(0, n - int(shortest * rate)):
        for b in range(a + int(shortest * rate), min(n - 1, a + int(longest * rate) + 1)):
            cost = ((pose[a] - pose[b]) ** 2).sum() + ((speed[a] - speed[b]) ** 2).sum()
            if best is None or cost < best[0]:
                best = (cost, a, b)
    cost, a, b = best
    return closed(clip, a, b), cost, (a, b)


def closed(clip, a, b):
    """Frames a to b as a loop: the end drifts into the start, so that both meet."""
    count = b - a
    turns, hips = clip.turns[a:b].copy(), clip.hips[a:b].copy()
    t = np.linspace(0, 1, count, endpoint=False)
    way = clip.hips[b] - clip.hips[a]
    hips -= t[:, None] * way
    spin = heading(way)
    turns, hips = spin @ turns, hips @ spin.T
    ease = t ** 2 * (3 - 2 * t)
    # What is missing at the seam, spread over the loop.
    gap = spin @ clip.turns[a] @ np.swapaxes(clip.turns[b], -1, -2) @ spin.T
    turns = mix(np.tile(np.eye(3), (count, len(gap), 1, 1)), np.tile(gap, (count, 1, 1, 1)), ease) @ turns
    hips[:, :2] -= hips[:, :2].mean(0)
    if np.hypot(*way[:2]) < 0.3:
        turns, hips = spin.T @ turns, hips @ spin
    made = Clip(clip.skeleton, turns, hips, clip.rate, float(np.hypot(*way[:2])), True)
    return ground(made)


def resample(clip, count):
    """The same loop in another number of frames."""
    at = np.arange(count) * len(clip) / count
    a, b, t = at.astype(int), (at.astype(int) + 1) % len(clip), at % 1
    return clip.copy(turns=mix(clip.turns[a], clip.turns[b], t), hips=clip.hips[a] * (1 - t)[:, None] + clip.hips[b] * t[:, None])


def in_step(clip):
    """Starts the loop when the left foot is farthest ahead."""
    left = clip.heads()[:, clip.skeleton.index["foot_l"], 1]
    return clip.copy(turns=np.roll(clip.turns, -int(left.argmin()), 0), hips=np.roll(clip.hips, -int(left.argmin()), 0))


def snapshot(rig, skeleton):
    """The pose a rig is in now, as turns away from rest."""
    return np.array([(rig.matrix_world @ rig.pose.bones[n].matrix).to_3x3().normalized() @ (rig.matrix_world @ rig.data.bones[n].matrix_local).to_3x3().normalized().transposed() for n in skeleton.names])


ARM = ("clavicle", "upperarm", "lowerarm", "hand")


def hold(clip, pose, sides="lr", swing=0.3, legs=False):
    """Arms (and what hangs on them) from `pose`, a snapshot, over the clip's legs and trunk."""
    s = clip.skeleton
    chest = s.index["spine_03"]
    turns = clip.turns.copy()
    for side in sides:
        for i, name in enumerate(s.names):
            if not name.endswith(f"_{side}"):
                continue
            part = name.rsplit("_", 1)[0]
            if part in ("thigh", "calf", "foot", "ball"):
                continue
            wanted = pose[chest].T @ pose[i]
            if part in ("clavicle", "upperarm", "lowerarm"):
                own = np.swapaxes(clip.turns[:, chest], -1, -2) @ clip.turns[:, i]
                middle = to_matrix(np.median(np.where((to_quat(own) * to_quat(own[:1])).sum(-1, keepdims=True) < 0, -1, 1) * to_quat(own), axis=0))
                away = own @ middle.T
                part_of = mix(np.tile(np.eye(3), (len(clip), 1, 1)), away, np.full(len(clip), swing))
                turns[:, i] = clip.turns[:, chest] @ part_of @ wanted
            else:
                # Hands and fingers keep their grip on the forearm.
                fore = s.index[f"lowerarm_{side}"]
                turns[:, i] = turns[:, fore] @ (pose[fore].T @ pose[i])
    return clip.copy(turns=turns)


def look_ahead(clip, share):
    """Turns neck and head back towards where the body goes."""
    turns = clip.turns.copy()
    for name in ("neck_01", "head"):
        i = clip.skeleton.index[name]
        turns[:, i] = mix(turns[:, i], np.tile(np.eye(3), (len(clip), 1, 1)), np.full(len(clip), share))
    return clip.copy(turns=turns)


def put(rig, clip, frame):
    """Poses a rig as one frame of a clip."""
    from mathutils import Matrix
    s = clip.skeleton
    m = clip.matrices()[frame]
    world = np.array(rig.matrix_world)
    back = np.linalg.inv(world)
    for i, name in enumerate(s.names):
        rest = np.array(rig.data.bones[name].matrix_local)
        here = back @ m[i] @ world
        above = back @ m[s.parents[i]] @ world if s.parents[i] >= 0 else np.eye(4)
        rig.pose.bones[name].matrix_basis = Matrix(np.linalg.inv(rest) @ np.linalg.inv(above) @ here @ rest)
