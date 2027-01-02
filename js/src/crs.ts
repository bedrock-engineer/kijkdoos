import proj4 from "proj4";
import { Matrix4 } from "three";

/** A projected coordinate system in metres, with heights. */
export interface Crs {
  /** Such as `EPSG:28992`. */
  code: string;
  /** Its PROJ string. Rotations in `+towgs84` are in arcseconds. */
  proj4: string;
}

/** Amersfoort / RD New, within 10 cm of RDNAPTRANS2018 at Eindhoven. */
export const RD_NEW: Crs = {
  code: "EPSG:28992",
  proj4:
    "+proj=sterea +lat_0=52.1561605555556 +lon_0=5.38763888888889 +k=0.9999079 +x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.4171,50.3319,465.5524,-0.398957388243134,0.343987817378283,-1.87740163998045,4.0725 +units=m +no_defs +type=crs",
};

export type Point = [x: number, y: number, z: number];

const RADIUS = 6378137;
const E2 = 6.69437999014e-3;

function lonLatToEcef(lon: number, lat: number, height: number): Point {
  const [l, p] = [lon, lat].map((degrees) => (degrees * Math.PI) / 180);
  const n = RADIUS / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const r = (n + height) * Math.cos(p);
  return [r * Math.cos(l), r * Math.sin(l), (n * (1 - E2) + height) * Math.sin(p)];
}

export function toLonLat(crs: Crs, x: number, y: number): [lon: number, lat: number] {
  return proj4(crs.proj4, "WGS84", [x, y]) as [number, number];
}

/** Where a point in ECEF is on the map. */
export function ecefToXY(crs: Crs, ecef: Point): [x: number, y: number] {
  const [x, y] = proj4("+proj=geocent +datum=WGS84 +units=m +no_defs", crs.proj4, [...ecef]);
  return [x, y];
}

/**
 * The matrix from ECEF, where 3D Tiles are, to the CRS around `center`. A matrix is flat and the
 * earth isn't: heights are 0.3 m off at 2 km from the center, and 2 m at 5 km.
 *
 * @param geoidHeight What to add to the CRS's heights to get heights above the ellipsoid.
 */
export function ecefToCrs(crs: Crs, [x, y, z]: Point, geoidHeight: number): Matrix4 {
  const at = (dx: number, dy: number, dz: number) =>
    lonLatToEcef(...toLonLat(crs, x + dx, y + dy), z + dz + geoidHeight);
  const o = at(0, 0, 0);
  const axis = (a: Point, b: Point) => a.map((v, i) => (v - b[i]) / 200) as Point;
  const u = axis(at(100, 0, 0), at(-100, 0, 0));
  const v = axis(at(0, 100, 0), at(0, -100, 0));
  const w = axis(at(0, 0, 100), at(0, 0, -100));
  // prettier-ignore
  const toEcef = new Matrix4().set(
    u[0], v[0], w[0], o[0],
    u[1], v[1], w[1], o[1],
    u[2], v[2], w[2], o[2],
    0, 0, 0, 1,
  );
  return new Matrix4().makeTranslation(x, y, z).multiply(toEcef.invert());
}
