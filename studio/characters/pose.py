"""Poses as directions of bones, which read like stage directions: `{"upperarm_r": (-0.3, -0.5, -0.8)}`.
Axes: +X is the character's left, -Y ahead, +Z up."""
import math

import bpy
from mathutils import Matrix, Quaternion, Vector


def update():
    bpy.context.view_layer.update()


def spin(bone, rotation):
    head = bone.head.copy()
    bone.matrix = Matrix.Translation(head) @ rotation.to_matrix().to_4x4() @ Matrix.Translation(-head) @ bone.matrix
    update()


def aim(rig, name, direction):
    bone = rig.pose.bones[name]
    spin(bone, (bone.tail - bone.head).normalized().rotation_difference(Vector(direction).normalized()))


def twist(rig, name, degrees):
    bone = rig.pose.bones[name]
    spin(bone, Quaternion((bone.tail - bone.head).normalized(), math.radians(degrees)))


def turn(rig, name, axis, degrees):
    spin(rig.pose.bones[name], Quaternion(Vector(axis), math.radians(degrees)))


def face_fist(rig, side, up, share=0.5):
    """Rolls forearm and hand until the fist's axis, from little finger to index, points along `up`."""
    bones = rig.pose.bones
    hand = bones[f"hand_{side}"]
    way = (hand.tail - hand.head).normalized()
    flat = lambda v: (v - way * v.dot(way)).normalized()
    now, want = flat(bones[f"index_01_{side}"].head - bones[f"pinky_01_{side}"].head), flat(Vector(up))
    angle = math.atan2(way.dot(now.cross(want)), now.dot(want))
    fore = bones[f"lowerarm_{side}"]
    spin(fore, Quaternion((fore.tail - fore.head).normalized(), angle * share))
    way = (hand.tail - hand.head).normalized()
    now, want = flat(bones[f"index_01_{side}"].head - bones[f"pinky_01_{side}"].head), flat(Vector(up))
    spin(hand, Quaternion(way, math.atan2(way.dot(now.cross(want)), now.dot(want))))


def fist(rig, side, curl=68.0, thumb=35.0):
    bones = rig.pose.bones
    for finger in ("index", "middle", "ring", "pinky"):
        for joint in (1, 2, 3):
            bone = bones[f"{finger}_0{joint}_{side}"]
            axis = (bones[f"index_01_{side}"].head - bones[f"pinky_01_{side}"].head).normalized()
            hand = bones[f"hand_{side}"]
            palm = (bones[f"thumb_03_{side}"].tail - bones[f"middle_01_{side}"].head)
            flat = (hand.tail - hand.head).normalized()
            normal = flat.cross(axis)
            sign = -1 if normal.dot(palm) < 0 else 1
            # Turning `way` towards the palm.
            spin(bone, Quaternion(axis, math.radians(curl * (0.9 if joint == 1 else 1.05)) * (1 if flat.cross(axis).dot(normal) > 0 else -1) * (-sign if axis.cross(flat).dot(normal) > 0 else sign) * -1))
    for joint in (2, 3):
        bone = bones[f"thumb_0{joint}_{side}"]
        target = (bones[f"middle_02_{side}"].head - bone.head).normalized()
        now = (bone.tail - bone.head).normalized()
        full = now.rotation_difference(target)
        spin(bone, Quaternion().slerp(full, thumb / 90))


def strike(rig, directions, fists=(), ups=None):
    """Poses the rest pose: bones along directions, then fists turned so that what they hold points along `ups`."""
    for b in rig.pose.bones:
        b.matrix_basis = Matrix()
    update()
    for part in ("thigh", "calf", "foot", "clavicle", "upperarm", "lowerarm", "hand"):
        for side in "lr":
            if f"{part}_{side}" in directions:
                aim(rig, f"{part}_{side}", directions[f"{part}_{side}"])
    for side, up in (ups or {}).items():
        face_fist(rig, side, up)
    for side in "lr":
        # A hand that holds nothing hangs half open.
        fist(rig, side) if side in fists else fist(rig, side, 20, 14)
    update()
