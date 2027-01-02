import Coordinates from "@giro3d/giro3d/core/geographic/Coordinates.js";
import CoordinateSystem from "@giro3d/giro3d/core/geographic/CoordinateSystem.js";
import Extent from "@giro3d/giro3d/core/geographic/Extent.js";
import Instance from "@giro3d/giro3d/core/Instance.js";
import ColorLayer from "@giro3d/giro3d/core/layer/ColorLayer.js";
import ElevationLayer from "@giro3d/giro3d/core/layer/ElevationLayer.js";
import GiroMap from "@giro3d/giro3d/entities/Map.js";
import { MapLightingMode } from "@giro3d/giro3d/entities/MapLightingOptions.js";
import Tiles3D from "@giro3d/giro3d/entities/Tiles3D.js";
import type ImageFormat from "@giro3d/giro3d/formats/ImageFormat.js";
import TiledImageSource from "@giro3d/giro3d/sources/TiledImageSource.js";
import XYZ from "ol/source/XYZ.js";
import * as THREE from "three";
import { bagPanden, type LonLatBox } from "./bag";
import { ecefToCrs, ecefToXY, toLonLat, type Crs, type Point } from "./crs";
import { Look } from "./look/look";
import { readGlb } from "./glb";
import { Model, type ModelData } from "./model";
import { ModelNavigation, type Navigation } from "./navigation";
import { grow, isInside, isMostlyInside, type Polygon } from "./polygon";
import type { MapSource, TerrainSource, TilesSource } from "./sources";
import { Terrarium } from "./terrarium";

export interface ViewerOptions {
  /** The coordinate system everything is drawn in. */
  crs: Crs;
  /** Where the models are, with the height of the ground there. */
  center: Point;
  /** What to add to the CRS's heights to get heights above the ellipsoid, for 3D Tiles. */
  geoidHeight: number;
}

export type ViewName = "building" | "below" | "area";

export interface ViewerEvents {
  /** The ids that are selected after a click; shift-click adds an element or takes it out. */
  select: string[];
  /** The credit lines of what is on screen, which its sources ask you to show. */
  credits: string[];
}

/** What is under the mouse. */
export interface Hit {
  point: THREE.Vector3;
  distance: number;
  /** The id of the element, if it is one of a model. */
  id?: string;
  isGround: boolean;
}

// In pixels: the 3D BAG's tiles load within about 3 km of the camera, on a screen of 1080 pixels high
const TILES_ERROR = 12;

const SKY = 0xe6eef5;

// In metres from the center: far enough that the haze hides the edge of the map
const MAP_REACH = 150_000;
const HAZE = { from: 60_000, to: 100_000 };

// How far the camera can go: in metres, and in times the radius of the models
const MAX_DISTANCE = 50_000;
const MAX_DISTANCE_WITHOUT_MAP = 10;

// In metres, for the camera as long as there are no models
const EMPTY_RADIUS = 60;

// From the middle of the models, in times their radius
const VIEWS: Record<ViewName, { offset: Point; above: number }> = {
  building: { offset: [-2.2, -2.5, 1.35], above: 0.45 },
  below: { offset: [-1.35, -1.8, -0.6], above: 0.15 },
  area: { offset: [6, -7.6, 6], above: 0 },
};

/** Shows georeferenced models and their surroundings in an HTML element. */
export class Viewer {
  readonly instance: Instance;
  readonly models: Model[] = [];

  #options: ViewerOptions;
  #extent: Extent;
  #map: GiroMap;
  #mapLayer?: ColorLayer;
  #terrain?: ElevationLayer;
  #tiles = new Map<TilesSource, Tiles3D>();
  #credits = new Map<string, string>();
  #navigation: Navigation = new ModelNavigation();
  #look: Look;
  #sun = new THREE.DirectionalLight(0xffffff, 1.6);
  #bounds = new THREE.Box3();
  #groundOpacity = 1;
  #selected: string[] = [];
  #listeners: { [E in keyof ViewerEvents]: Set<(event: ViewerEvents[E]) => void> } = {
    select: new Set(),
    credits: new Set(),
  };

  static async create(element: HTMLDivElement, options: ViewerOptions): Promise<Viewer> {
    const viewer = new Viewer(element, options);
    await viewer.#setUp();
    return viewer;
  }

  private constructor(element: HTMLDivElement, options: ViewerOptions) {
    this.#options = options;
    const { crs, center } = options;
    // The look's colors are Speckle's, which are mixed without color management
    THREE.ColorManagement.enabled = false;
    const system = CoordinateSystem.register(crs.code, crs.proj4);
    this.#extent = Extent.fromCenterAndSize(
      system,
      { x: center[0], y: center[1] },
      2 * MAP_REACH,
      2 * MAP_REACH,
    );
    this.instance = new Instance({
      target: element,
      crs: system,
      backgroundColor: SKY,
      renderer: {
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      },
    });
    const { renderer, view } = this.instance;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Only for the models: Giro3D's map skips the tone mapping
    renderer.toneMappingExposure = 1.5;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;
    renderer.shadowMap.autoUpdate = false;

    this.#map = new GiroMap({
      extent: this.#extent,
      side: THREE.DoubleSide,
      backgroundColor: "#eeece6",
      receiveShadow: true,
      lighting: { enabled: true, mode: MapLightingMode.LightBased },
    });
    view.minNearPlane = 0.5;
    this.camera.fov = 45;
    this.camera.updateProjectionMatrix();
    this.#look = new Look({
      renderer,
      scene: this.instance.scene,
      camera: this.camera,
      ground: this.#map.object3d,
      draw: () => this.instance.engine.render(this.instance.scene, this.camera),
      seesUnderground: () => this.#isUnderground(),
    });
  }

  get camera(): THREE.PerspectiveCamera {
    return this.instance.view.camera as THREE.PerspectiveCamera;
  }

  /** Whether everything is loaded and the finished picture is on screen. */
  get settled(): boolean {
    return !this.instance.loading && this.#look.settled;
  }

  /** The sphere around all models, or around the center as long as there are none. */
  get sphere(): THREE.Sphere {
    return this.#bounds.isEmpty()
      ? new THREE.Sphere(new THREE.Vector3(...this.#options.center), EMPTY_RADIUS)
      : this.#bounds.getBoundingSphere(new THREE.Sphere());
  }

  /** How far the camera can go. That is further with a map, tiles or terrain: there is more to see. */
  get maxDistance(): number {
    const withoutMap = MAX_DISTANCE_WITHOUT_MAP * this.#frame().radius;
    const hasMap = this.#mapLayer || this.#terrain || this.#tiles.size > 0;
    return hasMap ? Math.max(MAX_DISTANCE, withoutMap) : withoutMap;
  }

  /** Whether the lines and the soft shading are drawn. */
  get look(): boolean {
    return this.#look.enabled;
  }

  set look(enabled: boolean) {
    this.#look.enabled = enabled;
    this.instance.notifyChange();
  }

  /** How solid the ground is, from 0 to 1. From below it is never more than 0.5. */
  set groundOpacity(opacity: number) {
    this.#groundOpacity = opacity;
    this.#map.visible = opacity > 0; // or it hides the lines of what is below it
    this.instance.notifyChange(this.#map);
  }

  on<E extends keyof ViewerEvents>(
    event: E,
    listener: (event: ViewerEvents[E]) => void,
  ): () => void {
    this.#listeners[event].add(listener);
    return () => this.#listeners[event].delete(listener);
  }

  addModel(data: ModelData): Model {
    const model = new Model(data);
    this.models.push(model);
    void this.instance.add(model.mesh);
    this.#bounds.union(model.bounds);
    this.#aimSun();
    this.#redraw(true);
    return model;
  }

  /**
   * Adds the model in a glb file. The names of its nodes are the ids of the elements.
   *
   * Its x, y and z are metres to the east, up, and to the south in the viewer's CRS. For other
   * coordinates, `matrix` goes from (east, north, up) in the file to the CRS, column by column.
   */
  async addGlb(glb: ArrayBuffer, matrix?: ArrayLike<number>): Promise<Model> {
    return this.addModel(await readGlb(glb, matrix));
  }

  /** Marks the elements with these ids in every model. */
  select(ids: Iterable<string>): void {
    this.#selected = [...ids];
    this.models.forEach((model) => model.select(this.#selected));
    this.#redraw();
  }

  /** Colors the elements of every model; see `Model.colorBy`. */
  colorBy(color?: Parameters<Model["colorBy"]>[0]): void {
    this.models.forEach((model) => model.colorBy(color));
    this.#redraw();
  }

  /** Shows only some elements of every model; see `Model.filter`. */
  filter(isShown?: Parameters<Model["filter"]>[0]): void {
    this.models.forEach((model) => model.filter(isShown));
    this.#redraw(true);
  }

  view(name: ViewName): void {
    const { offset, above } = VIEWS[name];
    const { middle, radius } = this.#frame();
    const position = new THREE.Vector3(...offset).multiplyScalar(radius).add(middle);
    this.lookFrom(position.toArray(), [middle.x, middle.y, middle.z + above * radius]);
  }

  /** Puts the camera at a position and turns it to a target, both in the viewer's CRS. */
  lookFrom(position: Point, target: Point): void {
    this.#navigation.lookFrom(position, target);
    this.camera.updateMatrixWorld(true);
    this.instance.notifyChange(this.camera);
  }

  /** Changes how the mouse and fingers move the camera, which stays where it is. */
  setNavigation(navigation: Navigation): void {
    const from = this.camera.position.clone();
    const ahead = this.camera.getWorldDirection(new THREE.Vector3());
    const distance = Math.max(1, this.sphere.center.sub(from).dot(ahead));
    this.#navigation.onRemove(this);
    this.#navigation = navigation;
    navigation.onAdd(this);
    this.lookFrom(from.toArray(), ahead.multiplyScalar(distance).add(from).toArray());
  }

  /**
   * What is under the mouse. An element or a building comes before the ground, so that you can
   * point at what is below it.
   */
  pick(mouse: { clientX: number; clientY: number }): Hit | undefined {
    const ray = this.#ray(mouse);
    const [tile] = [...this.#tiles.values()]
      .filter((tiles) => tiles.visible)
      .flatMap((tiles) => ray.intersectObject(tiles.object3d))
      .sort((a, b) => a.distance - b.distance);
    const element = this.#pickElement(ray);
    if (element && !(tile?.distance < element.distance)) {
      return { ...element, isGround: false };
    }
    if (tile) {
      return { point: tile.point, distance: tile.distance, isGround: false };
    }
    const ground: THREE.Intersection[] = [];
    if (this.#map.visible) {
      this.#map.raycast(ray, ground as Parameters<GiroMap["raycast"]>[1]);
    }
    const [{ point, distance } = {}] = ground;
    return point && distance ? { point, distance, isGround: true } : undefined;
  }

  /** The sphere around an element, or around all models without an id. */
  sphereOf(id?: string): THREE.Sphere {
    const spheres = this.models.flatMap((model) => (id && model.sphereOf(id)) || []);
    return spheres.length ? spheres.reduce((a, b) => a.union(b)) : this.sphere;
  }

  async setMap(source: MapSource | undefined): Promise<void> {
    if (this.#mapLayer) {
      this.#map.removeLayer(this.#mapLayer, { disposeLayer: true });
      this.#mapLayer = undefined;
    }
    this.#credit("map", source?.attribution);
    if (source) {
      this.#mapLayer = new ColorLayer({
        extent: this.#extent,
        source: this.#imageSource(source.url, 256, source.maxZoom),
      });
      await this.#map.addLayer(this.#mapLayer);
    }
    this.instance.notifyChange(this.#map);
  }

  /** Without terrain the ground is flat, at the height of the center. */
  async setTerrain(source: TerrainSource | undefined): Promise<void> {
    if (this.#terrain) {
      this.#map.removeLayer(this.#terrain, { disposeLayer: true });
      this.#terrain = undefined;
    }
    this.#credit("terrain", undefined);
    try {
      if (source) {
        const zoom = await this.#finestZoom(source);
        this.#terrain = new ElevationLayer({
          extent: this.#extent,
          source: this.#imageSource(source.url, source.tileSize, zoom, new Terrarium()),
        });
        await this.#map.addLayer(this.#terrain);
        this.#credit("terrain", source.attribution);
      }
    } finally {
      this.#levelMap();
    }
  }

  /**
   * Adds 3D Tiles that load as the camera comes near.
   *
   * @param hideWithin Leaves out the buildings that stand mostly in this outline, in the CRS.
   */
  async addTiles(source: TilesSource, hideWithin?: Polygon): Promise<void> {
    const { crs, center, geoidHeight } = this.#options;
    const hidden = hideWithin ? await this.#footprintsIn(hideWithin) : [];
    const toCrs = ecefToCrs(crs, center, geoidHeight);
    const fromCrs = toCrs.clone().invert();
    const material = new THREE.MeshStandardMaterial({
      color: 0xd8d6d1,
      roughness: 0.8,
      side: THREE.DoubleSide,
      flatShading: true,
    });
    const entity = new Tiles3D({ url: source.url, errorTarget: TILES_ERROR });
    entity.object3d.matrixAutoUpdate = false;
    entity.object3d.matrix.copy(toCrs);
    entity.object3d.updateMatrixWorld(true);
    // Or it also loads the tiles around those in view
    entity.tiles.loadSiblings = entity.tiles.loadAncestors = false;
    // Giro3D draws again after a tile, but not after a part of the tileset's tree
    entity.tiles.addEventListener("load-tileset", () => this.instance.notifyChange(entity));
    entity.tiles.addEventListener("load-model", ({ scene }) => {
      scene.updateMatrixWorld(true);
      // One matrix for all tiles would be flat, and sink those far from the center into the ground
      const middle = new THREE.Box3().setFromObject(scene).getCenter(new THREE.Vector3());
      const [x, y] = ecefToXY(crs, middle.toArray());
      const tileToCrs = ecefToCrs(crs, [x, y, center[2]], geoidHeight);
      scene.applyMatrix4(tileToCrs.premultiply(fromCrs));
      scene.updateMatrixWorld(true);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          prepareTile(object, toCrs, hidden);
          object.material = material;
        }
      });
      this.#redraw(true);
    });
    entity.castShadow = entity.receiveShadow = true;
    await this.instance.add(entity);
    this.#tiles.set(source, entity);
    this.#credit(source.url, source.attribution);
    this.#redraw(true);
  }

  showTiles(source: TilesSource, visible: boolean): void {
    const entity = this.#tiles.get(source);
    if (entity) {
      entity.visible = visible;
      this.#credit(source.url, visible ? source.attribution : undefined);
      this.#redraw(true);
    }
  }

  dispose(): void {
    this.#look.dispose();
    this.#navigation.onRemove(this);
    this.models.forEach((model) => model.dispose());
    this.instance.dispose();
  }

  async #setUp(): Promise<void> {
    const { instance } = this;
    const { renderer, scene } = instance;
    await instance.add(this.#map);
    this.#levelMap();
    // Ambient light, a bit stronger from above, or walls without sun are black
    const ambient = new THREE.HemisphereLight(0xffffff, 0x333333, 1.63);
    ambient.position.set(0, 0, 1);
    scene.add(ambient);
    scene.fog = new THREE.Fog(SKY, HAZE.from, HAZE.to);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(4096, 4096);
    this.#sun.shadow.bias = -0.0005;
    this.#sun.shadow.normalBias = 0.05;
    this.#sun.shadow.radius = 2;
    scene.add(this.#sun, this.#sun.target);
    this.#aimSun();
    // Or the ground keeps the shadow of its earlier, coarser shape
    this.#map.addEventListener("elevation-loaded", () => {
      renderer.shadowMap.needsUpdate = true;
    });
    instance.addEventListener("before-render", () => {
      const opacity = Math.min(this.#groundOpacity, this.#isUnderground() ? 0.5 : 1);
      if (Math.abs(this.#map.opacity - opacity) > 1e-3) {
        this.#map.opacity = opacity;
      }
    });
    instance.addEventListener("after-render", () => this.#look.afterDraw());
    this.#listenForClicks();
    this.#navigation.onAdd(this);
    this.view("building");
  }

  #listenForClicks(): void {
    const { domElement } = this.instance;
    let down = new THREE.Vector2();
    domElement.addEventListener("pointerdown", (event) => {
      down = new THREE.Vector2(event.clientX, event.clientY);
    });
    domElement.addEventListener("pointerup", (event) => {
      const isDrag = down.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 4;
      if (isDrag || event.button !== 0) {
        return;
      }
      const hit = this.#pickElement(this.#ray(event));
      const clicked = hit ? [hit.id] : [];
      const before = event.shiftKey ? this.#selected : [];
      this.select([
        ...before.filter((id) => !clicked.includes(id)),
        ...clicked.filter((id) => !before.includes(id)),
      ]);
      this.#emit("select", [...this.#selected]);
    });
  }

  #ray({ clientX, clientY }: { clientX: number; clientY: number }): THREE.Raycaster {
    const { left, top, width, height } = this.instance.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    const x = ((clientX - left) / width) * 2 - 1;
    const y = 1 - ((clientY - top) / height) * 2;
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    return ray;
  }

  #pickElement(ray: THREE.Raycaster): ReturnType<Model["pick"]> {
    return this.models
      .flatMap((model) => model.pick(ray) ?? [])
      .sort((a, b) => a.distance - b.distance)[0];
  }

  #emit<E extends keyof ViewerEvents>(event: E, value: ViewerEvents[E]): void {
    this.#listeners[event].forEach((listener) => listener(value));
  }

  #credit(key: string, attribution: string | undefined): void {
    if (attribution) {
      this.#credits.set(key, attribution);
    } else {
      this.#credits.delete(key);
    }
    this.#emit("credits", [...this.#credits.values()]);
  }

  #redraw(shadows = false): void {
    this.instance.renderer.shadowMap.needsUpdate ||= shadows;
    this.instance.notifyChange();
  }

  /** The middle of the models at ground level, and how far they reach from it. */
  #frame(): { middle: THREE.Vector3; radius: number } {
    const { center, radius } = this.sphere;
    return { middle: center.setZ(this.#options.center[2]), radius: Math.max(10, radius) };
  }

  #aimSun(): void {
    const { middle, radius } = this.#frame();
    const reach = 4 * radius;
    this.#sun.target.position.copy(middle);
    this.#sun.position.set(-0.8, -1, 1.55).multiplyScalar(reach).add(middle);
    const { camera } = this.#sun.shadow;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach });
    camera.near = 1;
    camera.far = 4 * reach;
    camera.updateProjectionMatrix();
    this.#sun.updateMatrixWorld(true);
    this.#sun.target.updateMatrixWorld(true);
  }

  #levelMap(): void {
    this.#map.object3d.position.z = this.#terrain ? 0 : this.#options.center[2];
    this.#map.object3d.updateMatrixWorld(true);
    this.#redraw(true);
  }

  #isUnderground(): boolean {
    const { x, y, z } = this.camera.position;
    const coordinates = new Coordinates(this.#extent.crs, x, y);
    const elevation =
      this.#terrain && this.#map.getElevation({ coordinates }).samples.at(-1)?.elevation;
    return z < (elevation ?? this.#options.center[2]);
  }

  #imageSource(
    url: string,
    tileSize: number,
    maxZoom: number,
    format?: ImageFormat,
  ): TiledImageSource {
    const source = new XYZ({
      projection: "EPSG:3857",
      url,
      tileSize,
      maxZoom,
      crossOrigin: "anonymous",
    });
    // Without workers, whose files a one-file bundle can't load: the map would wait for them forever
    return new TiledImageSource({ source, format, enableWorkers: false });
  }

  async #finestZoom({ url, zooms }: TerrainSource): Promise<number> {
    const [lon, lat] = toLonLat(
      this.#options.crs,
      this.#options.center[0],
      this.#options.center[1],
    );
    const north = Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI;
    for (const zoom of zooms) {
      const tile = {
        z: zoom,
        x: Math.floor(((lon + 180) / 360) * 2 ** zoom),
        y: Math.floor(((1 - north) / 2) * 2 ** zoom),
      };
      const response = await fetch(
        url.replace(/{([xyz])}/g, (_, k: "x" | "y" | "z") => `${tile[k]}`),
      );
      if (response.ok) {
        return zoom;
      }
    }
    throw new Error(`No terrain at ${lon}, ${lat} in ${url}`);
  }

  #lonLatBox(reach: number): LonLatBox {
    const { crs, center } = this.#options;
    const [x, y] = center;
    const corners = [-reach, reach].flatMap((dx) =>
      [-reach, reach].map((dy) => toLonLat(crs, x + dx, y + dy)),
    );
    const lons = corners.map(([lon]) => lon);
    const lats = corners.map(([, lat]) => lat);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
  }

  /** The registered footprints that are mostly in the outline, or the outline itself. */
  async #footprintsIn(outline: Polygon): Promise<Polygon[]> {
    const system = this.#extent.crs;
    const panden = await bagPanden(this.#lonLatBox(150)).catch(() => []);
    const footprints = panden
      .map((rings): Polygon =>
        rings.map((ring) =>
          ring.map(([lon, lat]) => {
            const { x, y } = new Coordinates(CoordinateSystem.epsg4326, lon, lat).as(system);
            return [x, y];
          }),
        ),
      )
      .filter((footprint) => isMostlyInside(footprint, outline))
      .map((footprint) => grow(footprint, 0.7));
    return footprints.length ? footprints : [outline];
  }
}

/** Numbers a tile's buildings for the lines, and leaves out those mostly in the hidden areas. */
function prepareTile(mesh: THREE.Mesh, toCrs: THREE.Matrix4, hidden: Polygon[]): void {
  const { geometry } = mesh;
  mesh.castShadow = mesh.receiveShadow = true;
  if (!geometry.getAttribute("normal")) {
    geometry.computeVertexNormals();
  }
  const buildings = geometry.getAttribute("_feature_id_0");
  if (!buildings) {
    return;
  }
  geometry.setAttribute("element", buildings);
  if (!hidden.length || !geometry.index) {
    return;
  }
  const matrix = new THREE.Matrix4().multiplyMatrices(toCrs, mesh.matrixWorld);
  const positions = geometry.getAttribute("position");
  const corner = new THREE.Vector3();
  const counts = new Map<number, { within: number; all: number }>();
  for (let i = 0; i < positions.count; i++) {
    const building = buildings.getX(i);
    const count = counts.get(building) ?? { within: 0, all: 0 };
    counts.set(building, count);
    corner.fromBufferAttribute(positions, i).applyMatrix4(matrix);
    count.all++;
    count.within += Number(hidden.some((area) => isInside(corner.x, corner.y, area)));
  }
  const isShown = (building: number) => {
    const { within, all } = counts.get(building)!;
    return within <= all / 2;
  };
  const index = geometry.index.array;
  const shown = index.filter((_, i) => isShown(buildings.getX(index[i - (i % 3)])));
  geometry.setIndex(new THREE.BufferAttribute(shown, 1));
}
