import { expect, test } from "vitest";
import { edgePush, exitOf } from "./edges";

const [W, H] = [1920, 950];
const push = (x: number, y: number) => edgePush({ x, y }, W, H);

test("only a pointer at the edge moves the camera, and a corner moves it both ways", () => {
  expect(push(960, 400)).toEqual({ x: 0, y: 0 });
  expect(push(0, 400)).toEqual({ x: -1, y: 0 });
  expect(push(1919, 400)).toEqual({ x: 1, y: 0 });
  expect(push(1919, 949)).toEqual({ x: 1, y: 1 });
  // The map and the buttons begin 15 pixels from the edge.
  expect(push(15, 100)).toEqual({ x: 0, y: 0 });
  expect(push(1904, 900)).toEqual({ x: 0, y: 0 });
});

test("a pointer that jumped out of the window pushes the edge it went over", () => {
  const out = (x: number, y: number, dx: number, dy: number) => edgePush(exitOf({ x, y, dx, dy }, W, H), W, H);
  expect(out(1700, 300, 240, 10)).toEqual({ x: 1, y: 0 });
  expect(out(300, 120, -20, -150)).toEqual({ x: 0, y: -1 });
  expect(out(900, 800, 0, 200)).toEqual({ x: 0, y: 1 });
  expect(out(900, 400, 0, 0)).toEqual({ x: 0, y: 0 });
});
