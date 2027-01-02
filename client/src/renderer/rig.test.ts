import { expect, test } from "vitest";
import { TILT, ZOOM } from "../game/contract";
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

test("a hill below the lower edge counts as in view when its top reaches over that edge", () => {
  for (const level of [0, 6, 12]) {
    const camera = rig();
    camera.setGround({ size: 128, highest: 12, topAt: () => level } as unknown as Ground);
    for (let i = 0; i < 20; i++) camera.advance(0.5);
    const { x, z } = camera.center;
    for (const height of [0, 12]) for (let away = -120; away <= 120; away += 2) {
      const at = camera.project(x + away, height, z + away);
      if (at.y > 0 && at.y < 600) expect(camera.sees(x + away, z + away, 0.1), `${away} m away, ${height} m high, seen from ${level} m`).toBe(true);
    }
  }
});

test("a camera that was turned by hand finds back to the side it started from", () => {
  const camera = rig();
  const start = camera.corners();
  camera.turnBy(1.7);
  camera.advance(0.1);
  expect(camera.corners()[0]!.x).not.toBeCloseTo(start[0]!.x, 1);
  camera.straighten();
  camera.advance(0.1);
  camera.corners().forEach(({ x, z }, i) => { expect(x).toBeCloseTo(start[i]!.x, 3); expect(z).toBeCloseTo(start[i]!.z, 3); });
});

test("a player stays close to the land and on it, and who watches may see all of it", () => {
  const camera = rig();
  const edge = 128 * TILE;
  camera.setGround({ size: 128, highest: 0, topAt: () => 0 } as unknown as Ground);
  camera.zoomBy(0.01);
  expect(camera.zoom).toBe(ZOOM.far);
  for (const zoom of [1, 3]) for (const end of [-1, 1]) {
    camera.zoomBy(zoom);
    camera.moveTo(end * 1e6, end * 1e6, true);
    camera.advance(0.1);
    const inset = end < 0 ? camera.center.x : edge - camera.center.x;
    expect(inset).toBeGreaterThan(5);
    // The very corner of the land is still on the screen.
    const corner = camera.project(end < 0 ? 0 : edge, 0, end < 0 ? 0 : edge);
    expect(corner.y).toBeGreaterThan(0);
    expect(corner.y).toBeLessThan(600);
  }
  camera.farthest = ZOOM.whole;
  camera.zoomBy(0.01);
  expect(camera.zoom).toBe(ZOOM.whole);
});
