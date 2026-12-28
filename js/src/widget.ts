import type { RenderProps } from "@anywidget/types";
import type { Crs, Point } from "./crs";
import type { Polygon } from "./polygon";
import { MAPTERHORN, OPENSTREETMAP, PDOK_3D_BUILDINGS, PDOK_MAP } from "./sources";
import { Viewer, type ViewName } from "./viewer";
import css from "./widget.css?inline";

/** What the Python widget sends; see python/src/kijkdoos/viewer.py. */
interface Traits {
  /** Gzipped: triangles per element (uint32), positions (float32) and colors (uint8). */
  _geometry: DataView;
  _ids: string[];
  _scene: {
    crs: Crs;
    center: Point;
    geoidHeight: number;
    map: "pdok" | "openstreetmap" | null;
    terrain: boolean;
    /** The outline of the model, to leave the building itself out of the 3D BAG. */
    buildings: Polygon | null;
  };
  /** One color per element, or none for the elements' own colors. */
  _colors: (string | null)[];
  _legend: { title: string; items: [label: string, color: string][] } | null;
  selected: string[];
  height: number;
}

const MAPS = { pdok: PDOK_MAP, openstreetmap: OPENSTREETMAP };

async function unpack(geometry: DataView, elements: number) {
  const stream = new Blob([geometry as DataView<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  const bytes = await new Response(stream).arrayBuffer();
  const triangleCounts = new Uint32Array(bytes, 0, elements);
  const triangles = triangleCounts.reduce((sum, count) => sum + count, 0);
  return {
    triangleCounts,
    positions: new Float32Array(bytes, 4 * elements, 9 * triangles),
    colors: new Uint8Array(bytes, 4 * elements + 36 * triangles),
  };
}

function add<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return parent.appendChild(node);
}

async function render({ model, el }: RenderProps<Traits>): Promise<() => void> {
  add(el, "style", "", css);
  const root = add(el, "div", "kijkdoos");
  const canvas = add(root, "div", "canvas");
  const views = add(root, "div", "views");
  const legend = add(root, "div", "legend");
  const footer = add(root, "div", "credits");
  const problems = add(footer, "span", "problems");
  const credits = add(footer, "span");

  const setHeight = () => (root.style.height = `${model.get("height")}px`);
  setHeight();

  const scene = model.get("_scene");
  const ids = model.get("_ids");
  const viewer = await Viewer.create(canvas, scene);
  viewer.addModel({ ids, ...(await unpack(model.get("_geometry"), ids.length)) });
  viewer.view("building");

  for (const name of ["building", "below", "area"] satisfies ViewName[]) {
    const label = name[0].toUpperCase() + name.slice(1);
    add(views, "button", "", label).addEventListener("click", () => viewer.view(name));
  }

  const attempt = (what: string, loading: Promise<void>) =>
    loading.catch((error: unknown) => {
      console.error(error);
      problems.textContent += `${what} didn't load. `;
    });
  viewer.on("credits", (lines) => (credits.textContent = lines.join(" · ")));
  if (scene.map) {
    void attempt("The map", viewer.setMap(MAPS[scene.map]));
  }
  if (scene.terrain) {
    void attempt("The terrain", viewer.setTerrain(MAPTERHORN));
  }
  if (scene.buildings) {
    void attempt("The 3D BAG", viewer.addTiles(PDOK_3D_BUILDINGS, scene.buildings));
  }

  const setColors = () => {
    const colors = model.get("_colors");
    viewer.colorBy(colors.length ? (_, i) => colors[i] ?? undefined : undefined);
  };
  const setLegend = () => {
    const content = model.get("_legend");
    legend.hidden = !content;
    legend.replaceChildren();
    if (content) {
      add(legend, "strong", "", content.title);
      for (const [label, color] of content.items) {
        const item = add(legend, "div");
        add(item, "i").style.background = color;
        item.append(label);
      }
    }
  };
  const setSelected = () => viewer.select(model.get("selected"));
  setColors();
  setLegend();
  setSelected();

  viewer.on("select", (selected) => {
    model.set("selected", selected);
    model.save_changes();
  });
  const listeners = [
    ["change:height", setHeight],
    ["change:_colors", setColors],
    ["change:_legend", setLegend],
    ["change:selected", setSelected],
  ] as const;
  listeners.forEach(([event, listener]) => model.on(event, listener));
  return () => {
    listeners.forEach(([event, listener]) => model.off(event, listener));
    viewer.dispose();
  };
}

export default { render };
