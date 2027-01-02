import { expect, test } from "vitest";
import { TILT } from "../game/contract";
import type { Ground } from "./ground";
import { Rig } from "./rig";
import { TILE } from "./scale";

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

test("north is up, and a camera that was turned by hand finds back there", () => {
  const camera = rig();
  const north = { x: camera.center.x, z: camera.center.z - 10 };
  const above = () => { const at = camera.project(north.x, camera.center.y, north.z); return Math.abs(at.x - 400) < 0.1 && at.y < 300; };
  expect(above()).toBe(true);
  camera.turnBy(1.7);
  camera.advance(0.1);
  expect(above()).toBe(false);
  camera.faceNorth();
  camera.advance(0.1);
  expect(above()).toBe(true);
});

test("the screen stays on the land, apart from a margin, and never shows more than its width", () => {
  const camera = rig();
  const edge = 128 * TILE;
  camera.setGround({ size: 128, topAt: () => 0 } as unknown as Ground);
  const ends = () => { camera.advance(0.1); const corners = camera.corners(); return [Math.min(...corners.map(({ x }) => x)), Math.max(...corners.map(({ x }) => x)), Math.min(...corners.map(({ z }) => z)), Math.max(...corners.map(({ z }) => z))] as const; };
  const margin = () => 600 * 0.18 * camera.metresPerPixel;
  for (const zoom of [1, 4, 0.01]) {
    camera.zoomBy(zoom);
    camera.pan(-1e5, -1e5);
    const [west, , north] = ends();
    expect(west).toBeGreaterThanOrEqual(-margin() - 0.01);
    expect(north).toBeGreaterThanOrEqual(-margin() * 1.3);
    camera.pan(1e5, 1e5);
    const [, east, , south] = ends();
    expect(east).toBeLessThanOrEqual(edge + margin() + 0.01);
    expect(south).toBeLessThanOrEqual(edge + margin() * 1.3);
  }
  const [west, east] = ends();
  expect(east - west).toBeCloseTo(edge, 1);
});
