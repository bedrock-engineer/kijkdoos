import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import type { Point } from "./crs";
import { ModelControls } from "./model-controls";
import type { Viewer } from "./viewer";

/** How the mouse and fingers move the camera; see `Viewer.setNavigation`. */
export interface Navigation {
  onAdd(viewer: Viewer): void;
  onRemove(viewer: Viewer): void;
  /** Puts the camera at a position and turns it to a target, both in the viewer's CRS. */
  lookFrom(position: Point, target: Point): void;
}

/** As in Speckle's viewer: dragging turns the camera around the point under the mouse. */
export class ModelNavigation implements Navigation {
  #controls?: ModelControls;

  onAdd(viewer: Viewer): void {
    this.#controls = new ModelControls(viewer);
    viewer.instance.view.setControls(this.#controls);
  }

  onRemove(viewer: Viewer): void {
    viewer.instance.view.setControls(null);
    this.#controls?.dispose();
  }

  lookFrom(position: Point, target: Point): void {
    this.#controls?.lookFrom(position, target);
  }
}

/** As on a map: dragging slides the ground. */
export class MapNavigation implements Navigation {
  #controls?: MapControls;

  onAdd(viewer: Viewer): void {
    const controls = new MapControls(viewer.camera, viewer.instance.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.2;
    controls.zoomToCursor = true;
    controls.minDistance = 2;
    controls.addEventListener("start", () => {
      controls.maxDistance = viewer.maxDistance;
    });
    viewer.instance.view.setControls(controls);
    this.#controls = controls;
  }

  onRemove(viewer: Viewer): void {
    viewer.instance.view.setControls(null);
    this.#controls?.dispose();
  }

  lookFrom(position: Point, target: Point): void {
    this.#controls?.object.position.set(...position);
    this.#controls?.target.set(...target);
    this.#controls?.update();
  }
}
