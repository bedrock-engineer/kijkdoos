import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Point } from "./crs";
import type { Hit, Viewer } from "./viewer";

// What is left of the distance to the point under the mouse after one step of the wheel
const WHEEL_STEP = 0.88;
// In metres. Steps never get smaller than those for this distance, so that you go on through walls.
const NEAREST = 4;
// The part of a movement that is done in one frame
const DAMPING = 0.2;
// In milliseconds
const FLIGHT = 600;
// How far the ground counts, in times the height of the camera above it: the horizon is too far
const GROUND = 10;
// The room around what the camera flies to, in times its size
const MARGIN = 1.2;
// The zoom that is too small to go on with, as the logarithm of a distance
const SETTLED = 1e-3;

interface Flight {
  start: number;
  from: THREE.Vector3;
  to: THREE.Vector3;
  target: THREE.Vector3;
}

/**
 * Speckle's navigation. Dragging turns the camera around the point under the mouse, and with the
 * right button or shift, ctrl or cmd it slides. A double click flies to an element, or back to the
 * whole model.
 *
 * `target` is in front of the camera, as far away as the point under the mouse. Its distance sets
 * how fast the camera slides and zooms.
 */
export class ModelControls extends OrbitControls {
  #viewer: Viewer;
  /** What the camera turns around. Without it that is the target. */
  #pivot?: THREE.Vector3;
  #dot = document.createElement("div");
  /** What is left to zoom, as the logarithm of a distance, and the direction to zoom in. */
  #zoom = { left: 0, direction: new THREE.Vector3() };
  #flight?: Flight;
  #listeners = new AbortController();

  constructor(viewer: Viewer) {
    const { domElement } = viewer.instance;
    super(viewer.camera, domElement);
    this.#viewer = viewer;
    this.enableDamping = true;
    this.dampingFactor = DAMPING;
    this.zoomToCursor = true; // for two fingers
    Object.assign(this.#dot.style, {
      position: "absolute",
      width: "15px",
      height: "15px",
      margin: "-7.5px",
      borderRadius: "50%",
      background: "#047efb",
      opacity: "0.75",
      pointerEvents: "none",
    });
    this.#dot.hidden = true;
    domElement.parentElement!.append(this.#dot);
    const { signal } = this.#listeners;
    domElement.addEventListener("pointerdown", (event) => this.#press(event), { signal });
    domElement.addEventListener("dblclick", (event) => this.#fly(event), { signal });
    // Before three.js's own listener for the wheel, which zooms without damping
    domElement.addEventListener("wheel", (event) => this.#wheel(event), {
      signal,
      capture: true,
      passive: false,
    });
  }

  lookFrom(position: Point, target: Point): void {
    this.#stop();
    this.object.position.set(...position);
    this.target.set(...target);
    this.maxDistance = Infinity;
    this.update();
  }

  override update(deltaTime?: number | null): boolean {
    // three.js's constructor calls this before the fields are there
    if (!(#viewer in this)) {
      return super.update(deltaTime);
    }
    if (this.#flight) {
      this.#continueFlight(this.#flight);
      this.dispatchEvent({ type: "change" });
      return true;
    }
    const { position, quaternion } = this.object;
    const before = quaternion.clone();
    let moved = super.update(deltaTime);
    if (this.#pivot) {
      // three.js turned the camera around the target. The same turn around the pivot ends elsewhere.
      const turn = quaternion.clone().multiply(before.invert());
      const offset = this.target.clone().sub(this.#pivot);
      const shift = offset.clone().applyQuaternion(turn).sub(offset);
      position.add(shift);
      this.target.add(shift);
      this.#placeDot();
    }
    if (Math.abs(this.#zoom.left) > SETTLED) {
      this.#continueZoom();
      this.dispatchEvent({ type: "change" });
      moved = true;
    }
    this.object.updateMatrixWorld();
    return moved;
  }

  override dispose(): void {
    super.dispose();
    this.#listeners.abort();
    this.#dot.remove();
  }

  #press(event: PointerEvent): void {
    this.#stop();
    const hit = this.#viewer.pick(event);
    if (!event.isPrimary || event.button || event.shiftKey || event.ctrlKey || event.metaKey) {
      this.#moveTarget(this.#stepDistance(hit)); // three.js slides or zooms
      return;
    }
    const { center, radius } = this.#viewer.sphere;
    const around = 2 * (this.object.position.distanceTo(center) + radius);
    // Turning around something far behind the model would swing the model out of view
    if (hit && (hit.id !== undefined || hit.distance < around)) {
      this.#pivot = hit.point;
    }
    this.#moveTarget(this.#depth(this.#pivot ?? center));
    this.#showDot();
  }

  /** Shows the pivot as soon as the mouse moves, until the button is up. */
  #showDot(): void {
    const { signal } = this.#listeners;
    const show = () => {
      this.#dot.hidden = !this.#pivot;
      this.#placeDot();
    };
    const hide = () => {
      removeEventListener("pointermove", show);
      this.#dot.hidden = true;
    };
    addEventListener("pointermove", show, { once: true, signal });
    addEventListener("pointerup", hide, { once: true, signal });
    addEventListener("pointercancel", hide, { once: true, signal });
  }

  #placeDot(): void {
    if (this.#pivot && !this.#dot.hidden) {
      this.object.updateMatrixWorld();
      const { x, y } = this.#pivot.clone().project(this.object);
      this.#dot.style.left = `${50 + 50 * x}%`;
      this.#dot.style.top = `${50 - 50 * y}%`;
    }
  }

  #wheel(event: WheelEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (Math.abs(this.#zoom.left) <= SETTLED) {
      this.#stop();
      const hit = this.#viewer.pick(event);
      this.#moveTarget(this.#stepDistance(hit));
      const { left, top, width, height } = this.#viewer.instance.domElement.getBoundingClientRect();
      this.#zoom.direction
        .set(
          ((event.clientX - left) / width) * 2 - 1,
          1 - ((event.clientY - top) / height) * 2,
          0.5,
        )
        .unproject(this.object)
        .sub(this.object.position);
      // So that one metre along it is one metre forward
      this.#zoom.direction.divideScalar(this.#zoom.direction.dot(this.#forward()));
    }
    const pixels = event.deltaY * [1, 16, 100][event.deltaMode];
    // With ctrl it is two fingers on a trackpad, in small steps
    const steps = (event.ctrlKey ? THREE.MathUtils.clamp(10 * pixels, -100, 100) : pixels) / 100;
    this.#zoom.left += steps * -Math.log(WHEEL_STEP);
    this.dispatchEvent({ type: "change" });
  }

  #continueZoom(): void {
    const { position } = this.object;
    const part = this.#zoom.left * DAMPING;
    this.#zoom.left -= part;
    const distance = position.distanceTo(this.target);
    const step = this.#zoom.direction.clone().multiplyScalar(distance * (1 - Math.exp(part)));
    const { center } = this.#viewer.sphere;
    const after = step.clone().add(position).distanceTo(center);
    if (after > this.#viewer.maxDistance && after > position.distanceTo(center)) {
      this.#zoom.left = 0;
      return;
    }
    position.add(step);
    this.#moveTarget(distance * Math.exp(part));
  }

  #fly(event: MouseEvent): void {
    const id = this.#viewer.pick(event)?.id;
    const { center, radius } = this.#viewer.sphereOf(id);
    const { fov, aspect } = this.object as THREE.PerspectiveCamera;
    const half = THREE.MathUtils.degToRad(fov / 2);
    const narrowest = Math.min(half, Math.atan(Math.tan(half) * aspect));
    const back = (MARGIN * Math.max(radius, 0.5)) / Math.sin(narrowest);
    this.#stop();
    this.#flight = {
      start: performance.now(),
      from: this.object.position.clone(),
      to: center.clone().addScaledVector(this.#forward(), -back),
      target: center.clone(),
    };
    this.dispatchEvent({ type: "change" });
  }

  #continueFlight({ start, from, to, target }: Flight): void {
    const t = Math.min(1, (performance.now() - start) / FLIGHT);
    this.object.position.lerpVectors(from, to, THREE.MathUtils.smoothstep(t, 0, 1));
    this.#moveTarget(this.#depth(target));
    if (t === 1) {
      this.#flight = undefined;
    }
  }

  /** Ends what the camera was doing. */
  #stop(): void {
    this.#flight = this.#pivot = undefined;
    this.#zoom.left = 0;
    this.#dot.hidden = true;
  }

  /** How far away what is under the mouse is, for the size of a step. */
  #stepDistance(hit?: Hit): number {
    if (!hit) {
      return this.object.position.distanceTo(this.target);
    }
    const height = Math.abs(this.object.position.z - hit.point.z);
    return Math.min(this.#depth(hit.point), hit.isGround ? GROUND * height : Infinity);
  }

  #forward(): THREE.Vector3 {
    return new THREE.Vector3(0, 0, -1).applyQuaternion(this.object.quaternion);
  }

  #depth(point: THREE.Vector3): number {
    return point.clone().sub(this.object.position).dot(this.#forward());
  }

  /** Puts the target straight in front of the camera, which doesn't change the view. */
  #moveTarget(distance: number): void {
    const { position } = this.object;
    const ahead = Math.max(distance, NEAREST);
    this.target.copy(position).addScaledVector(this.#forward(), ahead);
    // How far two fingers can zoom out from here
    const room = this.#viewer.maxDistance - position.distanceTo(this.#viewer.sphere.center);
    this.maxDistance = ahead + Math.max(0, room);
  }
}
