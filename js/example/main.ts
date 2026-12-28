import {
  MAPTERHORN,
  PDOK_3D_BUILDINGS,
  PDOK_AERIAL,
  PDOK_MAP,
  RD_NEW,
  Viewer,
  type Point,
  type ViewName,
} from "../src";

interface Sixty5 {
  center: Point;
  geoidHeight: number;
  matrix: number[];
  triangleCounts: number[];
  outline: [number, number][];
  properties: Record<"id" | "name" | "class" | "storey" | "level", (string | number | null)[]>;
}

const COLORS = ["#4477aa", "#ee6677", "#228833", "#ccbb44", "#66ccee", "#aa3377", "#dd8844"];
const MAPS = { map: PDOK_MAP, aerial: PDOK_AERIAL, "": undefined };

const find = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

const [sixty5, bytes] = await Promise.all([
  fetch("sixty5.json").then((response) => response.json() as Promise<Sixty5>),
  fetch("sixty5.bin").then((response) => response.arrayBuffer()),
]);
const { center, geoidHeight, matrix, triangleCounts, outline, properties } = sixty5;
const triangles = triangleCounts.reduce((sum, count) => sum + count, 0);
const ids = properties.id as string[];

const viewer = await Viewer.create(find<HTMLDivElement>("viewer"), {
  crs: RD_NEW,
  center,
  geoidHeight,
});
viewer.addModel({
  positions: new Float32Array(bytes, 0, 9 * triangles),
  colors: new Uint8Array(bytes, 36 * triangles),
  triangleCounts,
  ids,
  matrix,
});
viewer.view("building");

function attempt(what: string, loading: Promise<void>) {
  loading.catch((error: unknown) => {
    console.error(error);
    find("problems").textContent += `${what} didn't load. `;
  });
}

viewer.on("credits", (credits) => (find("credits").textContent = credits.join(" · ")));
attempt("The map", viewer.setMap(PDOK_MAP));
attempt("The terrain", viewer.setTerrain(MAPTERHORN));
attempt("The 3D BAG", viewer.addTiles(PDOK_3D_BUILDINGS, [outline]));

viewer.on("select", (id) => {
  const index = id === undefined ? -1 : ids.indexOf(id);
  find("properties").hidden = index < 0;
  find("properties").replaceChildren(
    ...Object.entries(properties).flatMap(([name, values]) =>
      [name, values[index] ?? "none"].map((text, i) =>
        Object.assign(document.createElement(i ? "dd" : "dt"), { textContent: text }),
      ),
    ),
  );
});

find("views").addEventListener("click", ({ target }) => {
  if (target instanceof HTMLButtonElement) {
    viewer.view(target.value as ViewName);
  }
});
find<HTMLSelectElement>("color").addEventListener("change", ({ target }) => {
  const column = (target as HTMLSelectElement).value as "class" | "storey" | "";
  if (column === "") {
    viewer.colorBy();
    return;
  }
  const values = [...new Set(properties[column])];
  viewer.colorBy((_, i) => COLORS[values.indexOf(properties[column][i]) % COLORS.length]);
});
find<HTMLSelectElement>("map").addEventListener("change", ({ target }) => {
  attempt("The map", viewer.setMap(MAPS[(target as HTMLSelectElement).value as keyof typeof MAPS]));
});
find<HTMLInputElement>("opacity").addEventListener("input", ({ target }) => {
  viewer.groundOpacity = (target as HTMLInputElement).valueAsNumber;
});
find<HTMLInputElement>("terrain").addEventListener("change", ({ target }) => {
  const { checked } = target as HTMLInputElement;
  attempt("The terrain", viewer.setTerrain(checked ? MAPTERHORN : undefined));
});
find<HTMLInputElement>("buildings").addEventListener("change", ({ target }) => {
  viewer.showTiles(PDOK_3D_BUILDINGS, (target as HTMLInputElement).checked);
});
find<HTMLInputElement>("look").addEventListener("change", ({ target }) => {
  viewer.look = (target as HTMLInputElement).checked;
});

Object.assign(window, { viewer }); // to try things in the browser's console
