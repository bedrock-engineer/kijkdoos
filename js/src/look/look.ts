import * as THREE from "three";
import { SimplexNoise } from "three/examples/jsm/math/SimplexNoise.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { CORNERS } from "../parts-mesh";
import { speckleStaticAoGenerateFrag as aoShader } from "./speckle-ao";
import { speckleEdgesGeneratorFrag as edgeShader } from "./speckle-edges";

const FRAMES = 16;
// In metres. Speckle's shaders measure depth in parts of this, so it can't be the camera's, which is
// 100 km with the horizon in view: two walls 10 m apart would have no line between them.
const FAR = 2000;
const FULL_SCREEN =
  "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }";

// Far away the lines and the shading get lighter, or a distant neighbourhood turns black
const FADE = "0.85 * smoothstep(400., 1500., mix(cameraNear, cameraFar, depth))";
const speckle = (shader: string) => shader.replace(/void main\s*\(\s*\)/, "void speckle()");

const FADING_EDGES = `${speckle(edgeShader)}
void main() {
  speckle();
  ivec2 p = ivec2(gl_FragCoord.xy);
  float depth = min(getDepth(p), min(
    min(getDepth(p + ivec2(1, 0)), getDepth(p - ivec2(1, 0))),
    min(getDepth(p + ivec2(0, 1)), getDepth(p - ivec2(0, 1)))));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.), ${FADE});
}`;

const FADING_AO = `${speckle(aoShader)}
void main() {
  speckle();
  float depth = getLinearDepth(vUv);
  gl_FragColor.rgb *= 1. - ${FADE};
}`;

function halton(index: number, base: number): number {
  let [fraction, result] = [1, 0];
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    fraction /= base;
    result += fraction * (i % base);
  }
  return result;
}

/** A material that draws every mesh that isn't behind the ground as data for a later pass. */
function dataMaterial(size: THREE.Vector2, body: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    blending: THREE.NoBlending,
    uniforms: {
      near: { value: 0 },
      far: { value: 0 },
      ground: { value: null },
      size: { value: size },
      corners: { value: null }, // of the `PartsMesh` that is drawn
    },
    vertexShader: `varying float vElement; varying vec3 vView;
      #ifdef USE_INSTANCING
        ${CORNERS}
      #else
        attribute float element;
      #endif
      void main() {
        #ifdef USE_INSTANCING
          vElement = float(block.z);
          vec4 p = instanceMatrix * vec4(cornerAt(cornerIndex()), 1.);
        #else
          vElement = element;
          vec4 p = vec4(position, 1.);
        #endif
        p = modelViewMatrix * p; vView = p.xyz; gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `#include <common>
      #include <packing>
      uniform float near, far; uniform sampler2D ground; uniform vec2 size;
      varying float vElement; varying vec3 vView;
      void main() { if (gl_FragCoord.z > texture2D(ground, gl_FragCoord.xy / size).r + 1e-6) discard; ${body} }`,
  });
}

function pass(
  fragmentShader: string,
  uniforms: Record<string, unknown>,
  more: THREE.ShaderMaterialParameters = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: FULL_SCREEN,
    fragmentShader,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    ...more,
  });
}

function createTargets({ x, y }: THREE.Vector2) {
  const target = (options?: THREE.RenderTargetOptions) =>
    new THREE.WebGLRenderTarget(x, y, options);
  const sum = { type: THREE.HalfFloatType };
  return {
    ground: target({ depthTexture: new THREE.DepthTexture(x, y, THREE.FloatType) }),
    depth: target(),
    normal: target(),
    element: target(),
    ao: target(),
    edges: target(),
    aoSum: target(sum),
    edgesSum: target(sum),
  };
}

/** What the look needs to know about the scene it draws on. */
export interface LookScene {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ground: THREE.Object3D;
  /** Draws the scene without the look. */
  draw(): void;
  /** Whether things below the ground are in view, so that the ground hides no lines. */
  seesUnderground(): boolean;
}

/**
 * Thin lines and ambient occlusion over the drawn scene, with Speckle's shaders. Lines are drawn
 * with every picture; once the camera stops, 16 slightly shifted frames are averaged.
 */
export class Look {
  enabled = true;
  /** Whether the averaged picture is on screen. */
  settled = false;

  #scene: LookScene;
  #size = new THREE.Vector2();
  #targets?: ReturnType<typeof createTargets>;
  #quad = new FullScreenQuad();
  #simplex = new SimplexNoise();
  #noise?: THREE.DataTexture;
  #frame = 0;
  #request = 0;
  #depth: THREE.ShaderMaterial;
  #normal: THREE.ShaderMaterial;
  #element: THREE.ShaderMaterial;
  #ao: THREE.ShaderMaterial;
  #edges: THREE.ShaderMaterial;
  #add: THREE.ShaderMaterial;
  #blend: THREE.ShaderMaterial;

  constructor(scene: LookScene) {
    this.#scene = scene;
    const { camera } = scene;
    const size = this.#size;
    this.#depth = dataMaterial(
      size,
      "gl_FragColor = packDepthToRGBA(min((vView.z + near) / (near - far), 1.));",
    );
    this.#normal = dataMaterial(
      size,
      "gl_FragColor = vec4(packNormalToRGB(normalize(cross(dFdx(vView), dFdy(vView)))), 1.);",
    );
    this.#element = dataMaterial(
      size,
      "float i = vElement + 1.; gl_FragColor = vec4(mod(i, 256.) / 255., mod(floor(i / 256.), 256.) / 255., floor(i / 65536.) / 255., 1.);",
    );
    this.#ao = pass(
      FADING_AO,
      {
        tDepth: null,
        tNormal: null,
        size,
        cameraNear: 0,
        cameraFar: 0,
        cameraProjectionMatrix: camera.projectionMatrix,
        cameraInverseProjectionMatrix: camera.projectionMatrixInverse,
        tanFov: 1,
        intensity: 1,
        bias: 0.01,
        kernelRadius: 30,
        tNoise: null,
        kernel: null,
      },
      { defines: { PERSPECTIVE_CAMERA: 1, NUM_FRAMES: FRAMES, KERNEL_SIZE: 16 } },
    );
    this.#edges = pass(
      FADING_EDGES,
      {
        tDepth: null,
        tNormal: null,
        tId: null,
        size,
        uDepthMultiplier: 1,
        uDepthBias: 0.001,
        uNormalMultiplier: 1,
        uNormalBias: 15,
        uOutlineThickness: 1,
        uOutlineDensity: 0.75,
        uOutlineColor: new THREE.Color(0x323232),
        uBackgroundColor: new THREE.Color(0xffffff),
        cameraNear: 0,
        cameraFar: 0,
      },
      { defines: { PERSPECTIVE_CAMERA: 1 } },
    );
    this.#add = pass(
      `varying vec2 vUv; uniform sampler2D frame; void main() { gl_FragColor = vec4(texture2D(frame, vUv).rgb / ${FRAMES}., 1.); }`,
      { frame: null },
      { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor },
    );
    this.#blend = pass(
      `varying vec2 vUv; uniform sampler2D ao, edges; uniform float useAo;
      void main() { gl_FragColor = vec4(min(mix(vec3(1.), 1. - texture2D(ao, vUv).rgb, useAo), texture2D(edges, vUv).rgb), 1.); }`,
      { ao: null, edges: null, useAo: 0 },
      {
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.ZeroFactor,
      },
    );
  }

  /** Call after each picture of the scene. */
  afterDraw(): void {
    cancelAnimationFrame(this.#request);
    this.settled = !this.enabled;
    if (!this.enabled) {
      return;
    }
    const targets = this.#resized();
    this.#aside(() => {
      this.#drawGround(targets);
      this.#drawEdges(targets);
      this.#over(null, targets.edges.texture);
    });
    this.#frame = 0;
    this.#request = requestAnimationFrame(() => this.#settle(targets));
  }

  dispose(): void {
    cancelAnimationFrame(this.#request);
    Object.values(this.#targets ?? {}).forEach((target) => target.dispose());
    this.#noise?.dispose();
    this.#quad.dispose();
    for (const material of [
      this.#depth,
      this.#normal,
      this.#element,
      this.#ao,
      this.#edges,
      this.#add,
      this.#blend,
    ]) {
      material.dispose();
    }
  }

  #resized(): ReturnType<typeof createTargets> {
    const size = this.#scene.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.#targets && size.equals(this.#size)) {
      return this.#targets;
    }
    Object.values(this.#targets ?? {}).forEach((target) => target.dispose());
    this.#size.copy(size);
    const targets = createTargets(size);
    this.#ao.uniforms.tDepth.value = this.#edges.uniforms.tDepth.value = targets.depth.texture;
    this.#edges.uniforms.tNormal.value = targets.normal.texture;
    this.#edges.uniforms.tId.value = targets.element.texture;
    for (const material of [this.#depth, this.#normal, this.#element]) {
      material.uniforms.ground.value = targets.ground.depthTexture;
    }
    this.#targets = targets;
    return targets;
  }

  /** Runs `draw` and puts the renderer and the scene back as they were. */
  #aside(draw: () => void): void {
    const { renderer, scene } = this.#scene;
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    const target = renderer.getRenderTarget();
    try {
      draw();
    } finally {
      scene.overrideMaterial = null;
      renderer.setRenderTarget(target);
      renderer.setClearColor(color, alpha);
    }
  }

  #clear(target: THREE.WebGLRenderTarget, color: number): void {
    const { renderer } = this.#scene;
    renderer.setRenderTarget(target);
    renderer.setClearColor(color, 1);
    renderer.clear();
  }

  #fill(target: THREE.WebGLRenderTarget | null, material: THREE.ShaderMaterial): void {
    this.#quad.material = material;
    this.#scene.renderer.setRenderTarget(target);
    this.#quad.render(this.#scene.renderer);
  }

  #over(ao: THREE.Texture | null, edges: THREE.Texture): void {
    Object.assign(this.#blend.uniforms.ao, { value: ao });
    Object.assign(this.#blend.uniforms.edges, { value: edges });
    this.#blend.uniforms.useAo.value = ao ? 1 : 0;
    this.#fill(null, this.#blend);
  }

  /** The depth of the ground, which hides the lines of what is below it. */
  #drawGround(targets: ReturnType<typeof createTargets>): void {
    const { renderer, scene, camera, ground, seesUnderground } = this.#scene;
    this.#clear(targets.ground, 0xffffff);
    if (seesUnderground() || !ground.visible) {
      return;
    }
    const visible = scene.children.map((object) => object.visible);
    for (const object of scene.children) {
      object.visible = object === ground || object instanceof THREE.Light;
    }
    renderer.render(scene, camera);
    scene.children.forEach((object, i) => (object.visible = visible[i]));
  }

  #drawEdges(targets: ReturnType<typeof createTargets>): void {
    const { renderer, scene, camera, ground } = this.#scene;
    const { visible } = ground;
    ground.visible = false;
    for (const [material, target, background] of [
      [this.#depth, targets.depth, 0xffffff],
      [this.#normal, targets.normal, 0x8080ff],
      [this.#element, targets.element, 0],
    ] as const) {
      material.uniforms.near.value = camera.near;
      material.uniforms.far.value = Math.max(FAR, 2 * camera.near);
      scene.overrideMaterial = material;
      this.#clear(target, background);
      renderer.render(scene, camera);
    }
    scene.overrideMaterial = null;
    ground.visible = visible;
    for (const { uniforms } of [this.#ao, this.#edges]) {
      uniforms.cameraNear.value = camera.near;
      uniforms.cameraFar.value = Math.max(FAR, 2 * camera.near);
    }
    this.#fill(targets.edges, this.#edges);
  }

  #drawAo(targets: ReturnType<typeof createTargets>): void {
    const random = () => Math.random() * 2 - 1;
    const noise = new Float32Array(64);
    for (let i = 0; i < noise.length; i += 4) {
      noise[i] = this.#simplex.noise3d(random(), random(), 0);
    }
    this.#noise?.dispose();
    this.#noise = new THREE.DataTexture(noise, 4, 4, THREE.RGBAFormat, THREE.FloatType);
    this.#noise.wrapS = this.#noise.wrapT = THREE.RepeatWrapping;
    this.#noise.needsUpdate = true;
    const { uniforms } = this.#ao;
    uniforms.tNoise.value = this.#noise;
    uniforms.tanFov.value = Math.tan(THREE.MathUtils.degToRad(this.#scene.camera.fov / 2));
    uniforms.kernel.value = Array.from({ length: 16 }, (_, i) =>
      new THREE.Vector3(random(), random(), Math.random())
        .normalize()
        .multiplyScalar(THREE.MathUtils.lerp(0.1, 1, (i / 16) ** 2)),
    );
    this.#clear(targets.ao, 0);
    this.#fill(targets.ao, this.#ao);
  }

  #settle(targets: ReturnType<typeof createTargets>): void {
    const { camera, draw } = this.#scene;
    this.#aside(() => {
      if (this.#frame === 0) {
        this.#clear(targets.aoSum, 0);
        this.#clear(targets.edgesSum, 0);
      }
      const { x, y } = this.#size;
      this.#frame++;
      camera.setViewOffset(x, y, halton(this.#frame, 2) - 0.5, halton(this.#frame, 3) - 0.5, x, y);
      this.#drawEdges(targets);
      this.#drawAo(targets);
      camera.clearViewOffset();
      this.#add.uniforms.frame.value = targets.ao.texture;
      this.#fill(targets.aoSum, this.#add);
      this.#add.uniforms.frame.value = targets.edges.texture;
      this.#fill(targets.edgesSum, this.#add);
    });
    if (this.#frame < FRAMES) {
      this.#request = requestAnimationFrame(() => this.#settle(targets));
      return;
    }
    this.#aside(() => {
      this.#scene.renderer.setRenderTarget(null);
      draw();
      this.#over(targets.aoSum.texture, targets.edgesSum.texture);
    });
    this.settled = true;
  }
}
