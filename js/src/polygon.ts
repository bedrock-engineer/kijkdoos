/** A polygon as rings of `[x, y]`: the outside, then the holes. */
export type Polygon = [x: number, y: number][][];

/** Whether the point is inside the polygon (even-odd over all rings). */
export function isInside(x: number, y: number, polygon: Polygon): boolean {
  let inside = false;
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function extentOf(polygon: Polygon) {
  const xs = polygon[0].map(([x]) => x);
  const ys = polygon[0].map(([, y]) => y);
  return {
    west: Math.min(...xs),
    east: Math.max(...xs),
    south: Math.min(...ys),
    north: Math.max(...ys),
  };
}

/** Whether more than half of the polygon's area is inside the other one, on a 30 x 30 grid. */
export function isMostlyInside(polygon: Polygon, other: Polygon): boolean {
  const { west, east, south, north } = extentOf(polygon);
  let [all, within] = [0, 0];
  for (let i = 0.5; i < 30; i++) {
    for (let j = 0.5; j < 30; j++) {
      const x = west + ((east - west) * i) / 30;
      const y = south + ((north - south) * j) / 30;
      if (isInside(x, y, polygon)) {
        all++;
        within += Number(isInside(x, y, other));
      }
    }
  }
  return within > all / 2;
}

/** Moves every corner `margin` away from the middle, so that points on the outline are inside. */
export function grow(polygon: Polygon, margin: number): Polygon {
  const { west, east, south, north } = extentOf(polygon);
  const [cx, cy] = [(west + east) / 2, (south + north) / 2];
  return polygon.map((ring) =>
    ring.map(([x, y]) => {
      const distance = Math.hypot(x - cx, y - cy) || 1;
      return [x + ((x - cx) / distance) * margin, y + ((y - cy) / distance) * margin];
    }),
  );
}
