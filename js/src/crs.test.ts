import { Vector3 } from "three";
import { expect, test } from "vitest";
import { ecefToCrs, ecefToXY, RD_NEW, toLonLat } from "./crs";

// Sixty5 in Eindhoven, from PROJ with the RDNAPTRANS2018 grids
const RD = [160071.5, 384156.5, 18.625] as const;
const LON_LAT = [5.4601517, 51.4464756] as const;
const ECEF = [3965272.2278, 379029.122, 4964702.1289] as const;

test("RD New is within 15 cm of RDNAPTRANS2018", () => {
  const [lon, lat] = toLonLat(RD_NEW, RD[0], RD[1]);
  expect(Math.abs(lon - LON_LAT[0]) * 69_400).toBeLessThan(0.15);
  expect(Math.abs(lat - LON_LAT[1]) * 111_200).toBeLessThan(0.15);
});

test("ECEF goes to RD New and NAP", () => {
  const p = new Vector3(...ECEF).applyMatrix4(ecefToCrs(RD_NEW, [...RD], 43.919));
  expect(p.distanceTo(new Vector3(...RD))).toBeLessThan(0.15);
});

test("ECEF goes to a place on the map", () => {
  const [x, y] = ecefToXY(RD_NEW, [...ECEF]);
  expect(Math.hypot(x - RD[0], y - RD[1])).toBeLessThan(0.15);
});
