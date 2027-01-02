import { expect, test } from "vitest";
import { TILT } from "../game/contract";
import { Rig } from "./rig";

/** A camera over the middle of nowhere that has come to rest. */
function rig(): Rig {
  const made = new Rig({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) } as HTMLCanvasElement);
  made.reducedMotion = true;
  made.resize(800, 600);
  made.moveTo(50_000, 50_000, true);
  made.advance(0.1);
  return made;
}

test("a key goes on to the next quarter, also from in between", () => {
  const camera = rig();
  camera.turnBy(0.3);
  camera.rotateBy(-1);
  expect(camera.rotation).toBe(0);
  camera.turnBy(0.3);
  camera.rotateBy(1);
  expect(camera.rotation).toBe(1);
  camera.rotateBy(1);
  expect(camera.rotation).toBe(2);
});

test("the tilt stays within what shows the land, and a steeper look shows less of it", () => {
  const camera = rig();
  camera.tilt = 90;
  expect(camera.tilt).toBe(TILT.steep);
  camera.advance(0.1);
  const steep = camera.reach;
  camera.tilt = 0;
  expect(camera.tilt).toBe(TILT.flat);
  camera.advance(0.1);
  expect(camera.reach).toBeGreaterThan(steep * 1.2);
});

test("what the corners of the screen show is in view at any turn and tilt", () => {
  const camera = rig();
  for (const tilt of [TILT.flat, TILT.usual, TILT.steep]) for (const turn of [0, 0.4, 1.7]) {
    camera.tilt = tilt;
    camera.turnBy(turn);
    camera.advance(0.1);
    for (const { x, z } of camera.corners()) {
      expect(camera.sees(x, z, 0.1)).toBe(true);
      const at = camera.project(x, camera.center.y, z);
      expect(Math.abs(at.x - 400)).toBeCloseTo(400, 1);
      expect(Math.abs(at.y - 300)).toBeCloseTo(300, 1);
    }
  }
});
