import type { RenderProps } from "@anywidget/types";
import type { Crs, Point } from "./crs";
import type { Polygon } from "./polygon";
import { MAPTERHORN, OPENSTREETMAP, PDOK_3D_BUILDINGS, PDOK_MAP } from "./sources";
import { Viewer, type ViewName } from "./viewer";
import css from "./widget.css?inline";

/** What the Python widget sends; see python/src/kijkdoos/viewer.py. */
interface Traits {
  /** Gzipped. */
  _glb: DataView;
  _scene: {
    /** From the glb, with z up, to the viewer's CRS. */
    matrix: number[];
    crs: Crs;
    center: Point;
    geoidHeight: number;
    map: "pdok" | "openstreetmap" | null;
    terrain: boolean;
    /** The outline of what stands in place of the buildings of the 3D BAG. */
    outline: Polygon | null;
    /** Whether the 3D BAG is there, and PROJ knows how high it is. */
    has_buildings: boolean;
  };
  /** Colors by id. The other elements have their own colors. */
  _colors: Record<string, string>;
  /** The ids of the elements that aren't shown. */
  _hidden: string[];
  _legend: { title: string; items: [label: string, color: string][] } | null;
  selected: string[];
  buildings: boolean;
  ground_opacity: number;
  height: number;
}

const MAPS = { pdok: PDOK_MAP, openstreetmap: OPENSTREETMAP };

async function unzip(bytes: DataView): Promise<ArrayBuffer> {
  const stream = new Blob([bytes as DataView<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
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
  const viewer = await Viewer.create(canvas, scene);
  await viewer.addGlb(await unzip(model.get("_glb")), scene.matrix);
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
  let tiles: Promise<void> | undefined;
  const setBuildings = () => {
    const shown = model.get("buildings") && scene.has_buildings;
    if (shown && !tiles) {
      tiles = viewer.addTiles(PDOK_3D_BUILDINGS, scene.outline ?? undefined);
      void attempt("The 3D BAG", tiles.then(setBuildings));
    } else {
      viewer.showTiles(PDOK_3D_BUILDINGS, shown);
    }
  };
  const setGround = () => (viewer.groundOpacity = model.get("ground_opacity"));
  const setHidden = () => {
    const hidden = new Set(model.get("_hidden"));
    viewer.filter((id) => !hidden.has(id));
  };

  const setColors = () => {
    const colors = model.get("_colors");
    viewer.colorBy((id) => colors[id]);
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
  setBuildings();
  setGround();
  setHidden();
  setColors();
  setLegend();
  setSelected();

  viewer.on("select", (selected) => {
    model.set("selected", selected);
    model.save_changes();
  });
  const listeners = [
    ["change:height", setHeight],
    ["change:buildings", setBuildings],
    ["change:ground_opacity", setGround],
    ["change:_hidden", setHidden],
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
