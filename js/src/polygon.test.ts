import { expect, test } from "vitest";
import { grow, isInside, isMostlyInside, type Polygon } from "./polygon";

const square = (x: number, y: number, size: number): Polygon => [
  [
    [x, y],
    [x + size, y],
    [x + size, y + size],
    [x, y + size],
  ],
];

test("a hole is outside", () => {
  const ring: Polygon = [...square(0, 0, 10), ...square(4, 4, 2)];
  expect(isInside(1, 1, ring)).toBe(true);
  expect(isInside(5, 5, ring)).toBe(false);
});

test("mostly inside means more than half of the area", () => {
  expect(isMostlyInside(square(4, 0, 10), square(0, 0, 10))).toBe(true);
  expect(isMostlyInside(square(6, 0, 10), square(0, 0, 10))).toBe(false);
});

test("a grown polygon holds its old corners", () => {
  expect(isInside(10, 10, grow(square(0, 0, 10), 0.5))).toBe(true);
});
