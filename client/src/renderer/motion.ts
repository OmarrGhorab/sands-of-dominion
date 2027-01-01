/**
 * Rigid part animation. Every vertex of a model carries the code of its own part and of that part's parent. The vertex
 * shader turns codes into rotations, so a thousand soldiers cost one draw call and no skinning.
 */
export const Motion = {
  none: 0, legLeft: 1, legRight: 2, armLeft: 3, armRight: 4, head: 5, torso: 6, weapon: 7, riderArm: 8,
  hoofFrontLeft: 10, hoofFrontRight: 11, hoofBackLeft: 12, hoofBackRight: 13, neck: 14, tail: 15,
  wheel: 20, throwArm: 21, ram: 22, sails: 23, flag: 24, gate: 25, bucket: 26, bridge: 27, sling: 28,
} as const;
export type Motion = (typeof Motion)[keyof typeof Motion];

const RULES: readonly [RegExp, Motion][] = [
  [/leg_fl$/, Motion.hoofFrontLeft],
  [/leg_fr$/, Motion.hoofFrontRight],
  [/leg_bl$/, Motion.hoofBackLeft],
  [/leg_br$/, Motion.hoofBackRight],
  [/^leg_?l/, Motion.legLeft],
  [/^leg_?r/, Motion.legRight],
  [/^(arm_?l|shield)/, Motion.armLeft],
  [/^arm_?r/, Motion.armRight],
  [/^(head|helmet)/, Motion.head],
  [/^(torso|body|chest)/, Motion.torso],
  [/^(weapon|sword|spear|bow|tool)/, Motion.weapon],
  [/_head$|^neck/, Motion.neck],
  [/tail$/, Motion.tail],
  [/^wheel/, Motion.wheel],
  [/^(throw|arm|beam|lever)/, Motion.throwArm],
  [/^sling/, Motion.sling],
  [/^ram/, Motion.ram],
  [/^(sail|blade|rotor|fan)/, Motion.sails],
  [/^(flag|banner|pennant|cloth)/, Motion.flag],
  [/^(gate|portcullis|door)/, Motion.gate],
  [/^(bridge|deck|ramp)/, Motion.bridge],
  [/^(bucket|rope)/, Motion.bucket],
];

/** `mounted` models keep the rider's legs still and swing only the weapon arm. */
export function motionOf(part: string, mounted = false): Motion {
  const motion = RULES.find(([pattern]) => pattern.test(part))?.[1] ?? Motion.none;
  if (!mounted) return motion;
  if (motion === Motion.armRight) return Motion.riderArm;
  return motion === Motion.legLeft || motion === Motion.legRight || motion === Motion.armLeft || motion === Motion.torso ? Motion.none : motion;
}
