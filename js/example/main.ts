import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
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
import { FootprintMap, type Background, type Footprint } from "./footprint-map";
import { splitter } from "./splitter";

interface Sixty5 {
  center: Point;
  geoidHeight: number;
  matrix: number[];
  outline: [number, number][];
  properties: Record<"id" | "name" | "class" | "storey" | "level", (string | number | null)[]>;
}

const COLORS = ["#4477aa", "#ee6677", "#228833", "#ccbb44", "#66ccee", "#aa3377", "#dd8844"];
const MAPS = { map: PDOK_MAP, aerial: PDOK_AERIAL, "": undefined };

const find = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

const json = async <T>(url: string) => (await fetch(url)).json() as Promise<T>;

splitter(find("separator"), find("panes"));
find<HTMLDetailsElement>("tools").open = matchMedia("(min-width: 901px)").matches;

const [sixty5, glb, building, footprints] = await Promise.all([
  json<Sixty5>("sixty5.json"),
  fetch("sixty5.glb").then((response) => response.arrayBuffer()),
  json<FeatureCollection<Polygon | MultiPolygon>>("sixty5-outline.geojson"),
  json<{ features: Footprint[] }>("sixty5-footprints.geojson"),
]);
const map = new FootprintMap(find("footprints"), building.features[0], footprints.features);
const { center, geoidHeight, matrix, outline, properties } = sixty5;
const ids = properties.id as string[];

const viewer = await Viewer.create(find<HTMLDivElement>("viewer"), {
  crs: RD_NEW,
  center,
  geoidHeight,
});
await viewer.addGlb(glb, matrix);
showBuilding();
viewer.groundOpacity = find<HTMLInputElement>("opacity").valueAsNumber;
find("loading").remove();

/** From the west, above the roofs, with the piles in sight through the ground. */
function showBuilding() {
  const [x, y, z] = center;
  viewer.lookFrom([x - 86, y - 19, z + 67], [x + 34, y + 19, z + 20]);
}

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

const element = (tag: string, ...children: (string | Node)[]) => {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
};

viewer.on("select", (selected) => {
  map.select(selected);
  const indices = selected.map((id) => ids.indexOf(id));
  const card = find("properties");
  card.hidden = !selected.length;
  if (selected.length > 1) {
    const items = indices.map((i) =>
      element("li", `${properties.class[i]}: ${properties.name[i]}`),
    );
    card.replaceChildren(`${selected.length} elements`, element("ul", ...items));
  } else if (selected.length) {
    const [i] = indices;
    card.replaceChildren(
      element("code", `${properties.class[i]}`),
      element("strong", `${properties.name[i]}`),
      `${properties.storey[i] ?? "No storey"}, at ${Number(properties.level[i]).toFixed(1)} m`,
    );
  }
});
find<HTMLSelectElement>("background").addEventListener("change", ({ target }) => {
  map.setBackground((target as HTMLSelectElement).value as Background);
});

find("views").addEventListener("click", ({ target }) => {
  if (!(target instanceof HTMLButtonElement)) {
    return;
  }
  if (target.value === "building") {
    showBuilding();
  } else {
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
  const colors = properties[column].map((value) => COLORS[values.indexOf(value) % COLORS.length]);
  const byId = new Map(ids.map((id, i) => [id, colors[i]]));
  viewer.colorBy((id) => byId.get(id));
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

Object.assign(window, { viewer, map }); // to try things in the browser's console
