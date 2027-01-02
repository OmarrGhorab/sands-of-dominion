"""What a character does in the game: clips of skinning matrices, at RATE pictures a second.

Walking, standing and falling come from recordings (motion.py) and gaits (gait.py). Blows are staged: a few moments of
where hips, trunk, hands and weapon are, with arms and legs reaching for their places. Each blow begins drawn back and
ends drawn back again, because the simulation decides a hit at the moment the blow begins."""
import math

import numpy as np
from scipy.interpolate import PchipInterpolator

import gait
import motion
from gear import CARRIED
from motion import Clip, turn

RATE = 24
FINGERS = ("thumb_", "index_", "middle_", "ring_", "pinky_")
UPPER = ("spine_03", "neck_01", "head", "clavicle", "upperarm", "lowerarm", "hand", *FINGERS)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def basis(way, hint):
    """A rotation whose first column is `way` and whose second leans to `hint`."""
    x = unit(way)
    y = np.asarray(hint, float) - x * (np.asarray(hint) @ x)
    y = unit(y) if np.linalg.norm(y) > 1e-6 else unit(np.cross(x, [0.3, 0.5, 0.8]))
    return np.stack([x, y, np.cross(x, y)], 1)


def limit(rotation, degrees):
    """The same turn, no further than `degrees`."""
    angle = math.acos(np.clip((np.trace(rotation) - 1) / 2, -1, 1))
    most = math.radians(degrees)
    return rotation if angle <= most else motion.mix(np.eye(3), rotation, most / angle)


class Pose:
    """One moment of a body. `turns` are away from rest, as in motion.Clip."""

    def __init__(self, skeleton, turns=None, hips=None):
        self.s = skeleton
        self.turns = np.tile(np.eye(3), (len(skeleton.names), 1, 1)) if turns is None else turns.copy()
        self.hips = skeleton.head("pelvis").copy() if hips is None else np.array(hips, float)
        self.held = {}

    def at(self, bone):
        """Where a bone begins."""
        chain, i, root = [], self.s.index[bone], self.s.index["pelvis"]
        while i != root:
            chain.append(i); i = self.s.parents[i]
        place = self.hips.copy()
        for i in reversed(chain):
            place = place + self.turns[self.s.parents[i]] @ (self.s.heads[i] - self.s.heads[self.s.parents[i]])
        return place

    def set(self, bone, rotation):
        """Turns a bone; what hangs on it comes along unless it is set afterwards."""
        i = self.s.index[bone]
        change = rotation @ self.turns[i].T
        family = {i}
        for j, p in enumerate(self.s.parents):
            if p in family:
                family.add(j)
        for j in family:
            self.turns[j] = change @ self.turns[j]

    def trunk(self, lean=0.0, twist=0.0, tilt=0.0, hip=0.0, look=0.75):
        r = np.radians
        full = lambda share: turn("Z", np.array(r(twist * share))) @ turn("Y", np.array(r(tilt * share))) @ turn("X", np.array(r(lean * share)))
        self.set("pelvis", turn("Z", np.array(r(hip))) @ turn("X", np.array(r(lean * 0.25))))
        for bone, share in (("spine_01", 0.4), ("spine_02", 0.7), ("spine_03", 1.0)):
            self.set(bone, full(share))
        self.set("neck_01", full(1 - look * 0.6))
        self.set("head", full(1 - look))

    def leg(self, side, foot, yaw=0.0, heel=0.0):
        """Puts a foot down: `foot` is where its ankle is, `heel` how many degrees the heel is up."""
        s = self.s
        hip, knee, ankle = (s.head(f"{b}_{side}") for b in ("thigh", "calf", "foot"))
        out = 1 if side == "l" else -1
        forward = turn("Z", np.array(math.radians(yaw * 0.7))) @ [0.12 * out, -1, 0]
        joint, end = reach(self.at(f"thigh_{side}"), np.asarray(foot, float), np.linalg.norm(knee - hip), np.linalg.norm(ankle - knee), forward)
        rest = [0, -1, 0]
        self.set(f"thigh_{side}", basis(joint - self.at(f"thigh_{side}"), forward) @ basis(knee - hip, rest).T)
        self.set(f"calf_{side}", basis(end - joint, forward) @ basis(ankle - knee, rest).T)
        flat = turn("Z", np.array(math.radians(yaw)))
        self.set(f"foot_{side}", flat @ turn("X", np.array(math.radians(heel))))
        self.set(f"ball_{side}", flat)

    def arm(self, side, place, axis=None, edge=None, elbow=None, wrist=40.0):
        """Brings a fist to `place`. With an `axis`, what it holds points there, and the wrist gives as far as it can."""
        s = self.s
        out = 1 if side == "l" else -1
        elbow = np.array([0.55 * out, 0.45, -0.9]) if elbow is None else np.asarray(elbow, float)
        shoulder, mid, hand = (s.head(f"{b}_{side}") for b in ("upperarm", "lowerarm", "hand"))
        G = grip(s, side)
        give, back = G[:3, 3] - hand, [0.0, 1.0, 0.0]
        start, place = self.at(f"upperarm_{side}"), np.asarray(place, float)
        turned = self.turns[s.index[f"hand_{side}"]].copy()
        for _ in range(4):
            joint, end = reach(start, place - turned @ give, np.linalg.norm(mid - shoulder), np.linalg.norm(hand - mid), elbow)
            upper = basis(joint - start, elbow) @ basis(mid - shoulder, back).T
            fore = basis(end - joint, elbow) @ basis(hand - mid, back).T
            turned = fore
            if axis is not None:
                way = np.asarray(edge, float) if edge is not None else end - joint
                want = np.stack([np.cross(-unit(flat(way, axis)), unit(axis)), -unit(flat(way, axis)), unit(axis)], 1) @ G[:3, :3].T
                # The forearm rolls with the hand; only what is left bends the wrist.
                roll = roll_about(want @ fore.T, unit(end - joint))
                fore_rolled = roll @ fore
                turned = limit(want @ fore_rolled.T, wrist) @ fore_rolled
                fore = motion.mix(fore, fore_rolled, 0.6)
        self.set(f"upperarm_{side}", upper)
        self.set(f"lowerarm_{side}", fore)
        self.set(f"hand_{side}", turned)
        if axis is not None:
            way = unit(flat(np.asarray(edge, float) if edge is not None else end - joint, axis))
            there = np.eye(4)
            there[:3, :3] = np.stack([np.cross(-way, unit(axis)), -way, unit(axis)], 1)
            there[:3, 3] = end + turned @ give
            self.held[side] = there @ np.linalg.inv(G)
            return there
        return None

    def support(self, weapon=None):
        """The left hand, palm up, under the stock of a crossbow in the right."""
        if weapon is None:
            hand, rest = self.turns[self.s.index["hand_r"]], self.s.head("hand_r")
            G = grip(self.s, "r")
            weapon = np.eye(4)
            weapon[:3, :3], weapon[:3, 3] = hand @ G[:3, :3], self.at("hand_r") + hand @ (G[:3, 3] - rest)
        right, ahead, up = -weapon[:3, 0], -weapon[:3, 1], weapon[:3, 2]
        self.arm("l", weapon[:3, 3] + ahead * 0.27 + up * 0.014, ahead, right + up * 0.35, wrist=55.0)


def flat(v, axis):
    axis = unit(axis)
    out = v - axis * (v @ axis)
    return out if np.linalg.norm(out) > 1e-5 else np.cross(axis, [1, 0, 0])


def roll_about(rotation, axis):
    """The part of a rotation that turns around `axis`."""
    q = motion.to_quat(rotation)
    along = q[1:] @ axis
    return motion.to_matrix(np.array([q[0], *(axis * along)]) if abs(q[0]) + abs(along) > 1e-6 else np.array([1.0, 0, 0, 0]))


def reach(start, end, a, b, bend):
    """Joint and end of two bones from `start` towards `end`, the joint sticking out to `bend`."""
    way = end - start
    far = np.linalg.norm(way)
    way = way / far
    far = np.clip(far, abs(a - b) + 0.03, (a + b) * 0.998)
    along = (a * a + far * far - b * b) / (2 * far)
    side = unit(flat(np.asarray(bend, float), way))
    return start + way * along + side * math.sqrt(max(0.0, a * a - along * along)), start + way * far


def grip(s, side):
    """gear.grip from rest places alone: weapon space to the rest pose of the hand."""
    wrist, middle, index, pinky, thumb = (s.head(f"{b}_{side}") for b in ("hand", "middle_01", "index_01", "pinky_01", "thumb_03"))
    way = unit(middle - wrist)
    up = unit(flat(index - pinky, way))
    palm = np.cross(way, up)
    palm = -palm if palm @ (thumb - middle) < 0 else palm
    out = np.eye(4)
    out[:3, :3] = np.stack([np.cross(-way, up), -way, up], 1)
    out[:3, 3] = middle - way * 0.008 + palm * 0.034
    return out


# ── Staged blows ──
# Each moment: seconds, then what changes. Places are metres for somebody 1.75 m tall: +X their left, -Y ahead, +Z up.
STANCE = {"feet": ((0.13, -0.34, 8), (-0.15, 0.30, -42))}
SQUARE = {"feet": ((0.16, -0.16, 12), (-0.17, 0.14, -24))}
ARCHER = {"feet": ((0.1, -0.24, -25), (-0.1, 0.24, -70))}
STAGES = {
    "thrust": dict(**STANCE, end=0.72, moments=[
        (0.0, dict(hips=(0, 0.1, -0.05), lean=5, twist=-36, r=(-0.33, 0.1, 1.06), axis=(0.1, -1, 0.05))),
        (0.17, dict(hips=(0, -0.13, -0.1), lean=15, twist=16, r=(-0.1, -0.79, 1.27), axis=(0.06, -1, 0.0))),
        (0.27, dict(hips=(0, -0.13, -0.1), lean=15, twist=16, r=(-0.1, -0.77, 1.26), axis=(0.06, -1, 0.0)))]),
    "pike": dict(**STANCE, end=0.78, second=0.62, moments=[
        (0.0, dict(hips=(0, 0.1, -0.06), lean=6, twist=-34, r=(-0.3, 0.26, 1.02), axis=(0.16, -1, 0.1))),
        (0.18, dict(hips=(0, -0.15, -0.12), lean=17, twist=-8, r=(-0.15, -0.44, 1.16), axis=(0.06, -1, 0.06))),
        (0.3, dict(hips=(0, -0.15, -0.12), lean=17, twist=-8, r=(-0.15, -0.42, 1.15), axis=(0.06, -1, 0.06)))]),
    "chop": dict(**STANCE, end=1.0, second=-0.42, moments=[
        (0.0, dict(hips=(0, 0.07, -0.02), lean=-5, twist=-26, r=(-0.27, -0.02, 1.58), axis=(-0.3, 0.75, 1.0), edge=(0, -1, 0.5))),
        (0.12, dict(hips=(0, -0.03, -0.05), lean=8, twist=-4, r=(-0.14, -0.4, 1.56), axis=(-0.05, -0.55, 1.0), edge=(0, -1, -0.5))),
        (0.22, dict(hips=(0, -0.12, -0.13), lean=24, twist=14, r=(-0.04, -0.66, 1.08), axis=(0.1, -1, -0.16), edge=(0, -0.2, -1))),
        (0.36, dict(hips=(0, -0.12, -0.13), lean=25, twist=14, r=(-0.03, -0.64, 1.04), axis=(0.1, -1, -0.2), edge=(0, -0.2, -1))),
        (0.68, dict(hips=(0, 0.0, -0.05), lean=8, twist=-10, r=(-0.16, -0.34, 1.3), axis=(-0.12, -0.35, 1.0), edge=(0, -1, -0.2)))]),
    "slash": dict(**STANCE, end=0.82, moments=[
        (0.0, dict(hips=(0, 0.08, -0.04), lean=0, twist=-34, r=(-0.34, 0.0, 1.62), axis=(-0.25, 0.75, 0.75), edge=(0, -0.7, 0.7))),
        (0.09, dict(hips=(0, -0.02, -0.06), lean=6, twist=-10, r=(-0.26, -0.36, 1.6), axis=(-0.35, -0.45, 1.0), edge=(0.3, -1, -0.2))),
        (0.17, dict(hips=(0, -0.11, -0.1), lean=14, twist=14, r=(-0.04, -0.77, 1.3), axis=(0.1, -1, 0.15), edge=(0.55, 0, -1))),
        (0.28, dict(hips=(0, -0.11, -0.1), lean=15, twist=26, r=(0.2, -0.52, 0.98), axis=(0.85, -0.6, -0.35), edge=(0.5, 0.5, -0.8))),
        (0.56, dict(hips=(0, 0.02, -0.05), lean=5, twist=-8, r=(-0.14, -0.3, 1.22), axis=(0.05, -0.45, 1.0), edge=(0.2, -1, 0)))]),
    "stab": dict(**STANCE, end=0.7, moments=[
        (0.0, dict(hips=(0, 0.06, -0.1), lean=12, twist=-28, r=(-0.3, -0.06, 1.12), axis=(0.1, -1, 0.1), l=(0.2, -0.38, 1.2), axis_l=(-0.2, -0.8, 0.5))),
        (0.13, dict(hips=(0, -0.16, -0.14), lean=22, twist=24, r=(0.0, -0.8, 1.2), axis=(0.1, -1, 0.15), l=(0.26, -0.1, 1.16), axis_l=(-0.2, -0.8, 0.5))),
        (0.24, dict(hips=(0, -0.16, -0.14), lean=22, twist=24, r=(0.0, -0.78, 1.19), axis=(0.1, -1, 0.15), l=(0.26, -0.1, 1.16), axis_l=(-0.2, -0.8, 0.5)))]),
    "throw": dict(**STANCE, end=1.7, gone=(0.2, 1.05), moments=[
        (0.0, dict(hips=(0, 0.15, -0.05), lean=-8, twist=-50, r=(-0.4, 0.3, 1.62), axis=(0.16, -1, 0.22), edge=(0, 0.2, 1), elbow=(-0.6, 0.6, -0.5))),
        (0.1, dict(hips=(0, -0.02, -0.05), lean=2, twist=-12, r=(-0.3, -0.12, 1.78), axis=(0.08, -1, 0.12), edge=(0, 0.2, 1), elbow=(-0.8, -0.2, -0.3))),
        (0.2, dict(hips=(0, -0.17, -0.1), lean=18, twist=26, r=(-0.08, -0.56, 1.52), axis=(0.05, -1, -0.1), edge=(0, 0, 1), elbow=(-0.7, 0.2, -0.7))),
        (0.42, dict(hips=(0, -0.15, -0.11), lean=22, twist=28, r=(0.08, -0.4, 0.98), axis=(0.05, -1, -0.1), edge=(0, 0, 1), elbow=(-0.6, 0.4, -0.7))),
        (1.0, dict(hips=(0, 0.0, -0.03), lean=6, twist=8, r=(0.16, -0.36, 1.1), axis=(0.1, -0.6, 0.9), edge=(0, -1, 0), elbow=(-0.6, 0.4, -0.7))),
        (1.4, dict(hips=(0, 0.1, -0.04), lean=-2, twist=-30, r=(-0.32, 0.02, 1.42), axis=(0.1, -1, 0.5), edge=(0, 0.3, 1), elbow=(-0.6, 0.6, -0.5)))]),
    "bow": dict(**ARCHER, end=1.45, left="bow", moments=[
        (0.0, dict(hips=(0, 0.0, -0.02), hip=-38, lean=0, twist=-64, l=(0.03, -0.74, 1.46), axis_l=(0.16, 0.0, 1), r=(-0.13, 0.03, 1.5), elbow=(-0.4, 1, 0.25))),
        (0.07, dict(hips=(0, 0.0, -0.02), hip=-38, lean=0, twist=-66, l=(0.03, -0.75, 1.45), axis_l=(0.16, -0.12, 1), r=(-0.24, 0.12, 1.5), elbow=(-0.4, 1, 0.2))),
        (0.3, dict(hips=(0, 0.0, -0.02), hip=-38, lean=2, twist=-58, l=(0.08, -0.6, 1.3), axis_l=(0.3, -0.2, 1), r=(-0.34, 0.1, 1.24), elbow=(-0.5, 1, -0.2))),
        (0.55, dict(hips=(0, 0.0, -0.03), hip=-38, lean=6, twist=-50, l=(0.14, -0.5, 1.14), axis_l=(0.5, -0.3, 1), r=(-0.33, 0.06, 0.94), elbow=(-0.6, 1, -0.2))),
        (0.9, dict(hips=(0, 0.0, -0.02), hip=-38, lean=6, twist=-46, l=(0.12, -0.52, 1.18), axis_l=(0.45, -0.2, 1), r=(0.0, -0.42, 1.18), elbow=(-0.8, 0.5, -0.5))),
        (1.12, dict(hips=(0, 0.0, -0.02), hip=-38, lean=2, twist=-56, l=(0.05, -0.63, 1.4), axis_l=(0.22, 0.0, 1), r=(-0.03, -0.4, 1.42), elbow=(-0.8, 0.5, 0.0)))]),
    "crossbow": dict(**STANCE, end=2.5, stock=True, moments=[
        (0.0, dict(hips=(0, 0.02, -0.03), hip=-20, lean=5, twist=-26, tilt=-5, r=(-0.13, -0.2, 1.45), axis=(0.0, 0.02, 1), edge=(0.06, -1, 0.02))),
        (0.06, dict(hips=(0, 0.05, -0.03), hip=-20, lean=2, twist=-28, tilt=-5, r=(-0.13, -0.16, 1.47), axis=(0.0, 0.12, 1), edge=(0.06, -1, 0.12))),
        (0.3, dict(hips=(0, 0.02, -0.03), hip=-20, lean=5, twist=-26, tilt=-4, r=(-0.13, -0.21, 1.43), axis=(0.0, 0.02, 1), edge=(0.06, -1, 0.02))),
        (0.75, dict(hips=(0, 0.0, -0.06), hip=-14, lean=18, twist=-16, r=(-0.1, -0.3, 1.1), axis=(0.1, -0.75, 0.6), edge=(0.15, -0.6, -0.8))),
        (1.1, dict(hips=(0, 0.02, -0.08), hip=-14, lean=24, twist=-16, r=(-0.1, -0.28, 1.02), axis=(0.1, -0.75, 0.6), edge=(0.15, -0.6, -0.8))),
        (1.4, dict(hips=(0, -0.01, -0.05), hip=-14, lean=17, twist=-12, r=(-0.1, -0.3, 1.1), axis=(0.1, -0.75, 0.6), edge=(0.15, -0.6, -0.8))),
        (1.7, dict(hips=(0, 0.02, -0.08), hip=-14, lean=23, twist=-16, r=(-0.1, -0.28, 1.03), axis=(0.1, -0.75, 0.6), edge=(0.15, -0.6, -0.8)))]),
    "dig": dict(**STANCE, end=1.5, second=-0.38, moments=[
        (0.0, dict(hips=(0, 0.06, -0.02), lean=-4, twist=-20, r=(-0.22, -0.06, 1.58), axis=(-0.15, 0.7, 1.0), edge=(0, -1, 0.5))),
        (0.17, dict(hips=(0, -0.03, -0.06), lean=14, twist=-4, r=(-0.1, -0.44, 1.44), axis=(-0.03, -0.6, 1.0), edge=(0, -1, -0.5))),
        (0.3, dict(hips=(0, 0.04, -0.17), lean=42, twist=6, r=(-0.04, -0.56, 0.76), axis=(0.03, -1, -0.32), edge=(0, -0.3, -1))),
        (0.62, dict(hips=(0, 0.05, -0.16), lean=42, twist=6, r=(-0.04, -0.48, 0.8), axis=(0.03, -1, -0.2), edge=(0, -0.3, -1))),
        (1.0, dict(hips=(0, 0.03, -0.07), lean=20, twist=-6, r=(-0.1, -0.38, 1.1), axis=(-0.05, -0.55, 0.9), edge=(0, -1, -0.2)))]),
    "hammer": dict(**SQUARE, end=0.85, moments=[
        (0.0, dict(hips=(0, 0.02, -0.03), lean=8, twist=-18, r=(-0.32, -0.2, 1.48), axis=(-0.1, 0.5, 1.0), edge=(0, -1, 0.3), l=(0.16, -0.44, 1.02))),
        (0.12, dict(hips=(0, 0.0, -0.05), lean=16, twist=0, r=(-0.16, -0.46, 1.14), axis=(0.05, -0.8, 0.5), edge=(0, -0.3, -1), l=(0.16, -0.45, 1.0))),
        (0.22, dict(hips=(0, 0.0, -0.05), lean=16, twist=1, r=(-0.16, -0.45, 1.17), axis=(0.05, -0.7, 0.6), edge=(0, -0.3, -1), l=(0.16, -0.45, 1.0)))]),
    "tend": dict(**SQUARE, end=3.0, moments=[
        (0.0, dict(hips=(0, 0.02, -0.12), lean=26, twist=4, l=(0.16, -0.46, 1.14), axis_l=(0, 0.05, 1), r=(-0.1, -0.5, 0.98))),
        (0.8, dict(hips=(0, 0.02, -0.14), lean=30, twist=10, l=(0.15, -0.46, 1.16), axis_l=(0, 0.05, 1), r=(0.02, -0.52, 0.92))),
        (1.6, dict(hips=(0, 0.02, -0.12), lean=27, twist=0, l=(0.17, -0.45, 1.13), axis_l=(0, 0.05, 1), r=(-0.16, -0.46, 1.02))),
        (2.3, dict(hips=(0, 0.02, -0.13), lean=29, twist=7, l=(0.16, -0.46, 1.15), axis_l=(0, 0.05, 1), r=(-0.02, -0.54, 0.94)))]),
    "ride_slash": dict(end=0.9, moments=[
        (0.0, dict(lean=4, twist=-22, tilt=4, r=(-0.42, 0.02, 1.68), axis=(-0.3, 0.7, 0.9), edge=(0, -0.7, 0.7))),
        (0.1, dict(lean=10, twist=-10, tilt=-6, r=(-0.46, -0.34, 1.56), axis=(-0.5, -0.5, 0.9), edge=(0, -1, -0.4))),
        (0.19, dict(lean=17, twist=4, tilt=-14, r=(-0.48, -0.46, 1.16), axis=(-0.45, -1, -0.1), edge=(0, 0, -1))),
        (0.32, dict(lean=14, twist=-12, tilt=-13, r=(-0.55, 0.08, 1.0), axis=(-0.6, 0.2, -0.7), edge=(0, 1, -0.5))),
        (0.6, dict(lean=6, twist=-20, tilt=-2, r=(-0.46, 0.06, 1.32), axis=(-0.5, 0.25, 1.0), edge=(0, -1, 0)))]),
    "ride_thrust": dict(end=0.85, moments=[
        (0.0, dict(lean=6, twist=-24, tilt=-3, r=(-0.33, 0.12, 1.16), axis=(0.06, -1, -0.1))),
        (0.17, dict(lean=18, twist=12, tilt=-8, r=(-0.25, -0.46, 1.14), axis=(0.0, -1, -0.24))),
        (0.3, dict(lean=18, twist=12, tilt=-8, r=(-0.25, -0.44, 1.14), axis=(0.0, -1, -0.24)))]),
    "ride_bow": dict(end=1.45, moments=[
        (0.0, dict(lean=2, twist=-46, l=(0.14, -0.64, 1.44), axis_l=(0.18, 0.0, 1), r=(-0.17, -0.02, 1.47), elbow=(-0.5, 1, 0.25))),
        (0.07, dict(lean=2, twist=-48, l=(0.14, -0.65, 1.43), axis_l=(0.18, -0.12, 1), r=(-0.3, 0.06, 1.47), elbow=(-0.5, 1, 0.2))),
        (0.5, dict(lean=6, twist=-34, l=(0.16, -0.5, 1.2), axis_l=(0.5, -0.3, 1), r=(-0.36, 0.04, 1.02), elbow=(-0.6, 1, -0.2))),
        (0.9, dict(lean=7, twist=-32, l=(0.16, -0.52, 1.2), axis_l=(0.45, -0.2, 1), r=(0.02, -0.44, 1.2), elbow=(-0.8, 0.5, -0.5))),
        (1.12, dict(lean=3, twist=-40, l=(0.15, -0.62, 1.38), axis_l=(0.22, 0.0, 1), r=(0.02, -0.42, 1.4), elbow=(-0.8, 0.5, 0.0)))]),
    "clap": dict(**SQUARE, end=1.0, moments=[
        (0.0, dict(hips=(0, 0.0, -0.01), lean=2, twist=-3, r=(-0.15, -0.36, 1.24), l=(0.15, -0.36, 1.24))),
        (0.12, dict(hips=(0, 0.0, -0.02), lean=5, twist=0, r=(-0.035, -0.4, 1.34), l=(0.035, -0.4, 1.34))),
        (0.3, dict(hips=(0, 0.0, -0.01), lean=3, twist=3, r=(-0.17, -0.34, 1.26), l=(0.17, -0.34, 1.26))),
        (0.48, dict(hips=(0, 0.0, -0.02), lean=5, twist=2, r=(-0.035, -0.4, 1.36), l=(0.035, -0.4, 1.36))),
        (0.62, dict(hips=(0, 0.0, -0.01), lean=3, twist=0, r=(-0.14, -0.36, 1.27), l=(0.14, -0.36, 1.27))),
        (0.74, dict(hips=(0, 0.0, -0.02), lean=5, twist=-2, r=(-0.035, -0.4, 1.34), l=(0.035, -0.4, 1.34)))]),
    "juggle": dict(**SQUARE, end=0.7, moments=[
        (0.0, dict(hips=(0.01, 0.0, -0.03), lean=3, r=(-0.14, -0.4, 1.16), l=(0.27, -0.36, 1.1))),
        (0.175, dict(hips=(0.0, 0.0, -0.04), lean=3, r=(-0.22, -0.38, 1.0), l=(0.2, -0.4, 1.0))),
        (0.35, dict(hips=(-0.01, 0.0, -0.03), lean=3, r=(-0.27, -0.36, 1.1), l=(0.14, -0.4, 1.16))),
        (0.525, dict(hips=(0.0, 0.0, -0.04), lean=3, r=(-0.2, -0.38, 1.02), l=(0.22, -0.38, 1.02)))]),
    "drum": dict(**SQUARE, end=1.2, moments=[
        (0.0, dict(hips=(0.015, 0.0, -0.03), lean=4, twist=-6, tilt=3, r=(0.02, -0.43, 1.36))),
        (0.14, dict(hips=(0.01, 0.0, -0.02), lean=2, twist=-9, tilt=2, r=(-0.14, -0.38, 1.36))),
        (0.3, dict(hips=(0.0, 0.0, -0.035), lean=4, twist=-5, r=(0.05, -0.42, 1.4))),
        (0.4, dict(hips=(-0.01, 0.0, -0.03), lean=3, twist=-7, r=(-0.06, -0.39, 1.4))),
        (0.5, dict(hips=(-0.015, 0.0, -0.035), lean=4, twist=-4, tilt=-2, r=(0.05, -0.42, 1.4))),
        (0.72, dict(hips=(-0.015, 0.0, -0.02), lean=1, twist=-10, tilt=-3, r=(-0.18, -0.36, 1.36))),
        (0.86, dict(hips=(0.0, 0.0, -0.035), lean=4, twist=-4, r=(0.02, -0.43, 1.36))),
        (1.04, dict(hips=(0.01, 0.0, -0.02), lean=2, twist=-8, tilt=2, r=(-0.14, -0.38, 1.36)))]),
}
# The arrow is seen from the moment it leaves the quiver until it flies.
for shot, drawn in (("bow", 0.6), ("ride_bow", 0.55)):
    STAGES[shot].update(nocked=CARRIED - 0.03, gone=(0.02, drawn))
# Who fights how: the stages for attack, shoot and work.
DOES = {
    "villager": dict(attack="dig", work="dig", repair="dig", shoot="throw"),
    "child": {}, "woman": dict(work="tend"), "elder": {}, "merchant": {}, "musician": dict(work="drum"), "juggler": dict(work="juggle"),
    "militia": dict(attack="pike"), "spearman": dict(attack="thrust"), "shieldman": dict(attack="thrust"), "halberdier": dict(attack="chop"), "mercenary": dict(attack="chop"),
    "swordsman": dict(attack="slash"), "heavy_infantry": dict(attack="slash"), "royal_guard": dict(attack="slash"), "commander": dict(attack="slash"), "infiltrator": dict(attack="stab"),
    "archer": dict(shoot="bow"), "longbowman": dict(shoot="bow"), "fire_archer": dict(shoot="bow"), "crossbowman": dict(shoot="crossbow"), "javelin_thrower": dict(shoot="throw"),
    "engineer": dict(attack="hammer", repair="hammer"), "medic": dict(work="tend"), "standard_bearer": dict(attack="thrust"),
    "scout": dict(attack="ride_thrust"), "lancer": dict(attack="ride_thrust"), "light_cavalry": dict(attack="ride_slash"), "heavy_cavalry": dict(attack="ride_slash"), "desert_rider": dict(attack="ride_slash"),
    "mounted_commander": dict(attack="ride_slash"), "mounted_archer": dict(shoot="ride_bow"), "caravan": {},
}
# Who sits down, talks and claps, and who of them keeps something in hand meanwhile.
TOWN = ("villager", "child", "woman", "elder", "merchant", "musician", "juggler")
LADEN = ("elder", "musician")
# Whose right hand is empty but for what these clips need: a mattock, an arrow. What a hunter throws is drawn by the game.
EMPTY_HANDED = ("villager", "archer", "longbowman", "mounted_archer")
# Walks and runs: recording, first and last frame, seen in a mirror.
STRIDES = {"soldier": ("08_01", 1, None, False), "other": ("08_01", 1, None, True), "run": ("09_03", 1, None, False)}


def stage(name, skeleton, hold_, seat=None):
    """Poses of a staged blow. `hold_` is how the arms carry things otherwise; `seat` the pose of a rider."""
    plan = STAGES[name]
    size = skeleton.head("upperarm_l")[2] / 1.45
    moments = plan["moments"] + [(plan["end"], plan["moments"][0][1])]
    times = [t for t, _ in moments]
    tracks = {}
    for key, default in dict(hips=(0, 0, 0), lean=0, twist=0, tilt=0, hip=0, r=None, l=None, axis=None, axis_l=None, edge=None, elbow=None).items():
        values = [m.get(key, default) for _, m in moments]
        if values[0] is not None:
            tracks[key] = PchipInterpolator(times, np.array(values, float).reshape(len(times), -1))
    poses, chest = [], skeleton.index["spine_03"]
    count = round(plan["end"] * RATE)
    for f in range(count):
        t = f / RATE
        # Hips lead, hands follow.
        now = {k: track(np.clip(t + {"hips": 0.03, "hip": 0.03, "twist": 0.015, "lean": 0.01}.get(k, 0), 0, plan["end"]))[()] for k, track in tracks.items()}
        p = Pose(skeleton, seat)
        if seat is None:
            p.hips = skeleton.head("pelvis") + np.array(now["hips"]) * size
        p.trunk(now["lean"][0], now["twist"][0], now["tilt"][0], now["hip"][0])
        if seat is not None:
            p.set("pelvis", np.eye(3))
            for bone in ("thigh_l", "thigh_r"):
                p.set(bone, seat[skeleton.index[bone]])
            p.trunk_only = True
        else:
            for side, (x, y, yaw) in zip("lr", plan["feet"]):
                ankle = skeleton.head(f"foot_{side}")
                lift = max(0.0, np.linalg.norm(p.at(f"thigh_{side}") - [x * size, y * size, ankle[2]]) - skeleton.leg() * 0.992)
                p.leg(side, (x * size, y * size - lift * 0.35, ankle[2] + lift), yaw, min(50.0, lift / 0.13 * 57))
        for side, mine, axis in (("r", "r", "axis"), ("l", "l", "axis_l")):
            if mine in now:
                there = p.arm(side, now[mine] * size, now.get(axis), now.get("edge") if side == "r" else None, now.get("elbow") if side == "r" else None)
                if side == "r":
                    weapon = there
            elif side == "l" and "second" in plan:
                p.arm("l", (weapon @ [0, 0, plan["second"], 1])[:3], weapon[:3, 2])
            elif side == "l" and "stock" in plan:
                p.support(weapon)
            else:
                # Carried as always, the shield kept in front while the trunk turns.
                back = turn("Z", np.array(math.radians(-0.55 * now["twist"][0]))) @ turn("X", np.array(math.radians(-0.6 * now["lean"][0])))
                for bone in ("upperarm", "lowerarm", "hand"):
                    i = skeleton.index[f"{bone}_{side}"]
                    p.set(f"{bone}_{side}", back @ p.turns[chest] @ hold_[chest].T @ hold_[i])
        if "nocked" in plan:
            # From the string to just above the fist on the bow.
            string, rest = now["r"] * size, now["l"] * size + [0, 0, 0.05]
            way = unit(rest - string)
            arrow = np.eye(4)
            arrow[:3, :3], arrow[:3, 3] = basis(way, [0, 0, 1])[:, [1, 2, 0]], string + way * plan["nocked"]
            p.held["r"] = arrow @ np.linalg.inv(grip(skeleton, "r"))
        if "gone" in plan and plan["gone"][0] <= t < plan["gone"][1]:
            p.held["r"] = None
        poses.append(p)
    return poses


def whole(clip, rate=RATE):
    """A recorded clip at our rate."""
    return motion.resample(clip, max(2, round(len(clip) / clip.rate * rate))).copy(rate=rate)


def planted(clip, first, last, l=(0, 0, 0), r=(0, 0, 0), hips=(0, 0), face=0, look=0):
    """These moments of somebody standing, with the feet, hips and head moved as `roster.STANDING` tells."""
    turns, places = [], []
    aside = turn("Z", math.radians(face))
    for f in range(first, last):
        p = Pose(clip.skeleton, clip.turns[f], clip.hips[f])
        feet = {s: (p.at(f"foot_{s}"), p.turns[clip.skeleton.index[f"foot_{s}"]].copy()) for s in "lr"}
        # Hips that go to one side drop on the other, and the back bends against it.
        drop = turn("Y", hips[0] * 1.9)
        p.hips += [hips[0], 0, -hips[1] - abs(hips[0]) * 0.1]
        upright = {b: p.turns[clip.skeleton.index[b]].copy() for b in ("spine_02", "spine_03", "neck_01", "head")}
        p.set("pelvis", aside @ drop @ p.turns[clip.skeleton.index["pelvis"]])
        for bone, share in (("spine_02", 0.8), ("spine_03", 0.65), ("neck_01", 0.3), ("head", 0.0)):
            p.set(bone, turn("Z", math.radians(face * share + look * (1 - share))) @ upright[bone])
        for s, (out, ahead, yaw) in (("l", l), ("r", r)):
            side = 1 if s == "l" else -1
            at, sole = feet[s]
            toes = sole @ [0, -1, 0]
            # Flat on the ground, which a recorded foot never quite is.
            p.leg(s, [at[0] + side * out, at[1] - ahead, clip.skeleton.head(f"foot_{s}")[2]], yaw=side * yaw + math.degrees(math.atan2(toes[0], -toes[1])))
        turns.append(p.turns); places.append(p.hips)
    return clip.copy(turns=np.array(turns), hips=np.array(places))


def supported(clip):
    """A crossbow carried in both hands."""
    poses = as_poses(clip)
    for p in poses:
        p.support()
    return clip.copy(turns=np.array([p.turns for p in poses]))


def standing(skeleton, hold_, name):
    """A few seconds of standing about, closed to a loop."""
    from roster import standing_as
    recording, at, way = standing_as(name)
    clip = motion.retarget(motion.Recording(recording), skeleton, 1, 1500)
    limbs = [skeleton.index[b] for b in ("thigh_l", "thigh_r", "calf_l", "calf_r", "spine_03", "head", "pelvis")]
    form = clip.turns[:, limbs].reshape(len(clip), -1)
    best = None
    for a in range(0, len(clip) - 75, 3):
        for b in range(a + 75, min(len(clip) - 1, a + 150), 3):
            drift = np.linalg.norm(clip.hips[a:b] - clip.hips[a], axis=1).max()
            cost = ((form[a] - form[b]) ** 2).sum() + 30 * max(0, drift - 0.03) + abs(a - at) * 0.002
            if best is None or cost < best[0]:
                best = (cost, a, b)
    loop = motion.closed(clip, best[1], best[2])
    loop = motion.look_ahead(whole(loop, 12), 0.5)
    return motion.hold(planted(loop, 0, len(loop), **way), hold_, swing=0.15)


def pacing(skeleton, hold_, kind, swing=0.3):
    name, start, end, flip = STRIDES[kind]
    clip = motion.retarget(motion.Recording(name), skeleton, start, end, mirror=flip)
    loop, cost, _ = motion.cycle(clip, 0.55 if kind == "run" else 0.85, 1.0 if kind == "run" else 1.5)
    loop = motion.look_ahead(motion.in_step(whole(loop)), 0.5)
    return motion.hold(loop, hold_, swing=swing) if hold_ is not None else loop


def as_poses(clip):
    return [Pose(clip.skeleton, clip.turns[f], clip.hips[f]) for f in range(len(clip))]


def falling(skeleton, hold_):
    """Knocked off the feet and onto the back."""
    clip = motion.retarget(motion.Recording("90_18"), skeleton, 50, 190)
    clip = whole(clip)
    low = clip.heads()[..., 2].min(1)
    poses = as_poses(clip)
    for f, p in enumerate(poses):
        limp = min(1.0, f / 14)
        for side in "lr":
            fore, hand = skeleton.index[f"lowerarm_{side}"], skeleton.index[f"hand_{side}"]
            p.set(f"hand_{side}", motion.mix(p.turns[fore] @ hold_[fore].T @ hold_[hand], p.turns[hand], limp))
        p.hips[2] += max(0.0, 0.09 - low[f])
    return poses


def skin(poses, skeleton, bones):
    """Skinning matrices (frames, bones, 4, 4) in Blender's axes, for the bones a figure keeps."""
    out = np.zeros((len(poses), len(bones), 4, 4))
    for f, p in enumerate(poses):
        clip = Clip(skeleton, p.turns[None], p.hips[None])
        m = clip.matrices()[0]
        for b, name in enumerate(bones):
            if name.startswith("held_"):
                side = name[-1]
                if side in p.held and p.held[side] is None:
                    out[f, b] = m[skeleton.index[f"hand_{side}"]] @ np.diag([0, 0, 0, 1.0])
                    continue
                out[f, b] = p.held.get(side, m[skeleton.index[f"hand_{side}"]])
            else:
                out[f, b] = m[skeleton.index[name]]
    return out


def to_game(m):
    """Matrices from Blender's axes to the game's."""
    swap = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1.0]])
    return swap @ m @ swap.T


def of(name, person, mount, saved):
    """Every clip of a character: bone names, the clip table and all matrices."""
    made = Maker()
    if person is None:
        return herd(name.removesuffix("_b"), motion.Skeleton(mount), made)
    s = motion.Skeleton(person)
    mine = [b for b in s.names if b != "Root" and not b.startswith(FINGERS)] + ["held_r", "held_l"]
    look, name = name, name.removesuffix("_b")
    does = DOES[name]
    if mount is None:
        march, stand = saved["march"], saved["stand"]
        civil = name in (*TOWN, "medic", "engineer")
        bare = name in TOWN and name not in LADEN
        draw = lambda poses: skin(unburdened(poses) if name == "woman" else poses, s, mine)
        carried = supported if name == "crossbowman" else lambda clip: clip
        made.add("idle", draw(as_poses(carried(standing(s, stand, look)))), rate=12)
        walk = pacing(s, None if bare else march, "other" if civil else "soldier")
        made.add("walk", draw(as_poses(carried(walk))), stride=walk.stride)
        run = pacing(s, None if bare else march, "run", 0.45)
        made.add("run", draw(as_poses(carried(run))), stride=run.stride)
        for key, which in does.items():
            if key == "attack" or which != does.get("attack"):
                made.add(key, draw(stage(which, s, stand)), hold=key in ("attack", "shoot"))
            else:
                made.same(key, "attack")
        if name in TOWN:
            made.add("sit", draw(sitting(s, stand if name in LADEN else None)), rate=8)
            made.add("talk", draw(as_poses(talking(s, stand if name in LADEN else None))), rate=12)
            if name not in LADEN:
                made.add("cheer", draw(hopping(s) if name == "child" else stage("clap", s, stand)))
        if name in ("villager", "woman"):
            made.add("carry", draw((loaded if name == "villager" else on_head)(walk)), stride=walk.stride)
        if name == "villager" or name not in TOWN:
            made.add("die", draw(falling(s, stand)), once=True)
        bones = mine
    else:
        m = motion.Skeleton(mount)
        seat, place = saved["seat"], saved["place"]
        beasts = [b for b in m.names]
        camel = name in ("desert_rider", "caravan")
        both = lambda clip, poses: np.concatenate([beast_space(clip, poses, place, s, mine), np.stack([clip.matrices()[:, m.index[b]] for b in beasts], 1)], 1)
        for key, which, count in (("idle", "stand", 48), ("walk", "walk", 24), ("run", "pace" if camel else "trot", 18), ("charge", "rush" if camel else "gallop", 14)):
            clip = gait.gait(m, which, count)
            rider, _ = gait.riding(clip, s, seat, "spine", place)
            made.add(key, both(clip, as_poses(rider)), stride=clip.stride, rate=12 if key == "idle" else RATE)
        for key, which in does.items():
            poses = stage(which, s, seat, seat)
            clip = gait.gait(m, "stand", len(poses))
            made.add(key, both(clip, poses), hold=True)
        clip = gait.gait(m, "stand", 26)
        rider, _ = gait.riding(clip, s, seat, "spine", place)
        made.add("die", toppled(both(clip, as_poses(rider)), m, len(mine), beasts), once=True)
        bones = mine + ["m:" + b for b in beasts]
    if name in EMPTY_HANDED:
        for key, (start, _) in made.spans.items():
            if key not in does or does[key] == "throw":
                made.rows[start][:, mine.index("held_r")] *= np.diag([0, 0, 0, 1.0])
    poses = to_game(np.concatenate(made.rows_in_order()))[:, :, :3]
    return {"bones": bones, "clips": made.table, "poses": poses, "height": float(s.head("head")[2] + 0.25 + (place[2, 3] if mount else 0))}


# Animals: how tall next to a horse, and which more they do than stand, walk and graze.
BEASTS = {
    "horse": dict(), "donkey": dict(),
    "camel": dict(rest=False, girth=0.1), "goat": dict(rest=False), "sheep": dict(rest=False), "cow": dict(size=0.95, rest=False, girth=0.17),
    "gazelle": dict(run="gallop", rest=False, dies=True),
    "dog": dict(size=0.88, run="gallop", rest=True),
    "lion": dict(size=0.74, run="gallop", rest=True, girth=0.08, dies=True, attack=[
        (0.0, dict(hips=(-0.1, -0.16), pitch=5, fore=(0.08, 0, 0), hind=(0.12, 0, 0), neck=(4, 4, 0), tail=(30, 30, 30))),
        (0.16, dict(hips=(0.42, 0.2), pitch=-30, arch=6, fore=(0.62, 0.95, 0.5), hind=(-0.05, 0, 0.3), neck=(4, 10, 6), tail=(50, 60, 60), paw=0.16)),
        (0.3, dict(hips=(0.72, 0.04), pitch=-8, arch=6, fore=(0.95, 0.4, 0.3), hind=(0.3, 0.02, 0.1), neck=(26, 26, 10), tail=(30, 20, 20), paw=0.2)),
        (0.44, dict(hips=(0.72, -0.1), pitch=4, arch=8, fore=(0.98, 0, 0), hind=(0.66, 0, 0), neck=(48, 50, 6), tail=(20, 10, 10), paw=0.1)),
        (0.62, dict(hips=(0.66, -0.1), pitch=2, arch=4, fore=(0.95, 0, 0), hind=(0.66, 0, 0), neck=(38, 30, -14), tail=(20, 20, 20), paw=0.1)),
        (0.9, dict(hips=(0.2, -0.06), pitch=0, fore=(0.4, 0.1, 0.2), hind=(0.3, 0.04, 0.1), neck=(10, 6, 0), tail=(20, 20, 20))),
        (1.1, dict(hips=(-0.1, -0.16), pitch=5, fore=(0.08, 0, 0), hind=(0.12, 0, 0), neck=(4, 4, 0), tail=(30, 30, 30)))]),
}
# Birds: how far they sit down on their legs.
BIRDS = {"hen": 0.14, "rooster": 0.12, "dove": 0.27, "crow": 0.24}


def herd(name, m, made):
    """What animals do by themselves."""
    if name in BIRDS:
        return flock(m, made, BIRDS[name])
    does = BEASTS[name]
    size = does.get("size", 1.0)
    for key, which, count in (("idle", "stand", 48), ("walk", "walk", 24)):
        clip = gait.gait(m, which, count, size)
        made.add(key, clip.matrices(), stride=clip.stride, rate=12 if key == "idle" else RATE)
    if "run" in does:
        clip = gait.gait(m, does["run"], 14, size)
        made.add("run", clip.matrices(), stride=clip.stride, rate=round(clip.rate / size ** 0.5))
    else:
        made.same("run", "walk")
    if "attack" in does:
        made.add("attack", gait.moments(m, does["attack"], 1.1, RATE, size).matrices(), hold=True)
    elif m.head("head")[2] - m.head("neck_1")[2] < 0.75:
        made.add("work", gait.gait(m, "graze", 54, size).matrices(), rate=6, once=True)
    if "rest" in does:
        made.add("sit", gait.lying(m, does["rest"], 36, size, does.get("girth", 0.1)).matrices(), rate=6)
    if does.get("dies"):
        start = gait.gait(m, "walk", 30, size).matrices()
        made.add("die", toppled(np.repeat(start[:1], 30, 0), m, 0, list(m.names), size), once=True)
    return laid_out(m, made)


def flock(m, made, low):
    for key, which, count in (("idle", "stand", 30), ("walk", "walk", 16), ("run", "run", 12), ("work", "peck", 44), ("fly", "fly", 12), ("glide", "glide", 12)):
        clip, flying = gait.fowl(m, which, count, low)
        rows = clip.matrices()
        # Spread wings are only there in the air.
        if not flying:
            centre = m.head("chest") + [0, 0, 0.02]
            for bone in ("wing_l", "wing_r", "tip_l", "tip_r"):
                rows[:, m.index[bone]] = gone(centre)
        made.add(key, rows, stride=clip.stride, rate={"stand": 8, "peck": 12, "fly": 40, "glide": 6}.get(which, RATE), once=which == "peck")
    return laid_out(m, made)


def gone(place):
    """A matrix that shrinks whatever hangs on it to one point."""
    out = np.zeros((4, 4))
    out[:3, 3], out[3, 3] = place, 1
    return out


def laid_out(m, made):
    poses = to_game(np.concatenate(made.rows_in_order()))[:, :, :3]
    return {"bones": ["m:" + b for b in m.names], "clips": made.table, "poses": poses, "height": float(m.head("head")[2])}


class Maker:
    def __init__(self):
        self.rows, self.table, self.spans, self.at = {}, {}, {}, 0

    def add(self, key, matrices, rate=RATE, stride=0.0, hold=False, once=False):
        self.rows[self.at] = matrices
        self.table[key] = {"first": self.at, "count": len(matrices), "rate": rate, **({"stride": round(stride, 3)} if stride else {}), **({"hold": True} if hold else {}), **({"once": True} if once else {})}
        self.spans[key] = (self.at, len(matrices))
        self.at += len(matrices)

    def same(self, key, other):
        self.table[key] = {k: v for k, v in self.table[other].items() if k != "hold"}

    def rows_in_order(self):
        return [self.rows[k] for k in sorted(self.rows)]


def loaded(walk):
    """Walking with something on the right shoulder."""
    poses = as_poses(walk)
    chest = walk.skeleton.index["spine_03"]
    for p in poses:
        p.arm("r", p.at("upperarm_r") + p.turns[chest] @ np.array([-0.02, -0.15, 0.24]), elbow=(-0.75, -0.55, -0.4))
    return poses


def on_head(walk):
    """Walking upright with a jar or a basket on the head, one hand up to steady it."""
    poses, head = as_poses(walk), walk.skeleton.index["head"]
    for p in poses:
        level = motion.mix(np.eye(3), p.turns[head], 0.25)
        p.set("neck_01", motion.mix(np.eye(3), p.turns[walk.skeleton.index["neck_01"]], 0.4))
        p.set("head", level)
        p.arm("r", p.at("head") + level @ np.array([-0.15, -0.03, 0.33]), elbow=(-1, 0.1, 0.15))
        burden = np.eye(4)
        burden[:3, :3], burden[:3, 3] = level, p.at("head") - level @ walk.skeleton.heads[head]
        p.held["l"] = burden
    return poses


def unburdened(poses):
    """What hangs on the left hand's own bone is only there while it is carried."""
    for p in poses:
        p.held.setdefault("l", None)
    return poses


def sitting(skeleton, hold_, seconds=7.0, rate=8):
    """Cross-legged on the ground, looking about, a hand lifted now and then to make a point."""
    size, count, poses = skeleton.head("upperarm_l")[2] / 1.45, round(seconds * rate), []
    lengths = [np.linalg.norm(skeleton.head(f"{b}_l") - skeleton.head(f"{a}_l")) for a, b in (("thigh", "calf"), ("calf", "foot"))]
    for f in range(count):
        t = 2 * math.pi * f / count
        p = Pose(skeleton)
        p.hips = np.array([0.006 * math.sin(t), 0.1 * size, 0.155 * size + 0.003 * math.sin(3 * t)])
        p.trunk(9 + 1.5 * math.sin(t), 5 * math.sin(t + 1), 1.5 * math.sin(2 * t), look=0.9)
        p.set("head", turn("Z", np.array(math.radians(22 * math.sin(t)))) @ p.turns[skeleton.index["head"]])
        for side, out, foot in (("l", 1, (-0.13, -0.16, 0.07)), ("r", -1, (0.15, -0.27, 0.075))):
            bend = np.array([out, -0.45, 0.2])
            joint, end = reach(p.at(f"thigh_{side}"), np.array(foot) * size, *lengths, bend)
            for bone, tip, a, b in (("thigh", "calf", p.at(f"thigh_{side}"), joint), ("calf", "foot", joint, end)):
                p.set(f"{bone}_{side}", basis(b - a, bend) @ basis(skeleton.head(f"{tip}_{side}") - skeleton.head(f"{bone}_{side}"), [0, -1, 0]).T)
            lifted = max(0.0, math.sin(t * 2 + 0.6)) ** 2 if side == "r" else max(0.0, math.sin(t + 3.4)) ** 4
            if hold_ is None or side == "r" and not lifted:
                rest_, point = np.array([0.27 * out, -0.24, 0.3]), np.array([0.2 * out, -0.42, 0.68])
                p.arm(side, (rest_ + (point - rest_) * lifted + [0, 0, 0.02 * math.sin(6 * t) * lifted]) * size, elbow=(0.8 * out, 0.5, -0.7))
        poses.append(p)
    return poses


def talking(skeleton, hold_):
    """Somebody telling a story with both hands, or with the one that is free."""
    clip = motion.retarget(motion.Recording("18_08"), skeleton, 1, None)
    limbs = [skeleton.index[b] for b in ("thigh_l", "thigh_r", "spine_03", "head", "pelvis", "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r")]
    form = clip.turns[:, limbs].reshape(len(clip), -1)
    swing = np.r_[0, np.cumsum(np.abs(np.diff(form[:, -18:], axis=0)).sum(1))]
    best = None
    for a in range(0, len(clip) - 120, 5):
        for b in range(a + 120, min(len(clip) - 1, a + 210), 5):
            drift = np.linalg.norm(clip.hips[a:b] - clip.hips[a], axis=1).max()
            cost = ((form[a] - form[b]) ** 2).sum() + 20 * max(0, drift - 0.05) - 0.04 * (swing[b] - swing[a])
            if best is None or cost < best[0]:
                best = (cost, a, b)
    loop = motion.look_ahead(whole(motion.closed(clip, best[1], best[2]), 12), 0.5)
    loop = planted(loop, 0, len(loop))
    if hold_ is None:
        return loop
    return motion.hold(loop, hold_, swing=0.15)


def hopping(skeleton):
    """A child that jumps for joy, both arms up."""
    size, poses = skeleton.head("upperarm_l")[2] / 1.45, []
    count = 16
    for f in range(count):
        t = f / count
        air = max(0.0, math.sin(math.pi * (t - 0.25) / 0.5)) if 0.25 < t < 0.75 else 0.0
        crouch = 0.14 * (math.cos(2 * math.pi * t) * 0.5 + 0.5) ** 2
        p = Pose(skeleton)
        p.hips = skeleton.head("pelvis") + np.array([0, 0, (0.2 * air - crouch) * size])
        p.trunk(10 * crouch / 0.14, 0, 0)
        for side, out in (("l", 1), ("r", -1)):
            p.leg(side, (0.1 * out * size, (0.02 + 0.05 * air) * size, skeleton.head(f"foot_{side}")[2] + 0.2 * air * size), 8 * out, 35 * air)
            p.arm(side, np.array([0.28 * out, -0.18, 1.25 + 0.5 * (1 - crouch / 0.14)]) * size + [0, 0, 0.12 * air * size], elbow=(out, 0.3, -0.2))
        poses.append(p)
    return poses


def beast_space(clip, poses, place, s, mine):
    """A rider's matrices, carried along by the animal's back."""
    back = clip.matrices()[:, clip.skeleton.index["spine"]]
    return (back @ place)[:, None] @ skin(poses, s, mine)


def toppled(rows, m, riders, beasts, size=1.0):
    """An animal, and its rider if it has one, goes down sideways: the legs give way, then the whole rolls over its left flank."""
    frames = len(rows)
    out = rows.copy()
    for f in range(frames):
        t = f / (frames - 1)
        drop = 1 - (1 - min(1, t / 0.55)) ** 2 if t < 0.55 else 1
        fall = math.radians(84) * (min(1, t / 0.8) ** 2.2)
        tip = np.eye(4)
        tip[:3, :3] = turn("Y", np.array(fall))
        # Around the line of its left feet.
        foot = np.array([0.22 * size, 0, 0])
        tip[:3, 3] = foot - tip[:3, :3] @ foot + [0, -0.25 * drop * size, 0]
        out[f] = tip @ out[f]
        for i, b in enumerate(beasts):
            if b.startswith(("radius_", "cannon_", "pastern_", "hoof_", "tibia_", "shank_", "ankle_", "toe_")):
                # Legs fold a little at knee and hock.
                joint = "radius" if b.startswith(("radius_", "cannon_", "pastern_", "hoof_")) else "tibia"
                head = np.array([*m.head(f"{joint}_{b[-1]}"), 1.0])
                centre = (out[f, riders + beasts.index(("humerus_" if joint == "radius" else "femur_") + b[-1])] @ head)[:3]
                fold = tip[:3, :3] @ turn("X", np.array(math.radians((38 if joint == "radius" else -30) * drop * (1 if b[-1] == "l" else 0.55)))) @ tip[:3, :3].T
                spin = np.eye(4); spin[:3, :3] = fold; spin[:3, 3] = centre - fold @ centre
                out[f, riders + i] = spin @ out[f, riders + i]
    return out
