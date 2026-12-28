import ImageFormat from "@giro3d/giro3d/formats/ImageFormat.js";
import * as THREE from "three";

/** Terrarium elevation tiles, which Giro3D doesn't read by itself. */
export class Terrarium extends ImageFormat {
  readonly type = "Terrarium";

  constructor() {
    super(true, THREE.FloatType);
  }

  async decode(blob: Blob) {
    const image = await createImageBitmap(blob, {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const { width, height } = image;
    const { data, red, blue } = await readPixels(image);
    image.close();
    const elevations = new Float32Array(2 * width * height);
    let [min, max] = [Infinity, -Infinity];
    for (let i = 0; i < width * height; i++) {
      const elevation =
        data[4 * i + red] * 256 + data[4 * i + 1] + data[4 * i + blue] / 256 - 32768;
      elevations[2 * i] = elevation;
      elevations[2 * i + 1] = 1;
      min = Math.min(min, elevation);
      max = Math.max(max, elevation);
    }
    const texture = new THREE.DataTexture(
      elevations,
      width,
      height,
      THREE.RGFormat,
      THREE.FloatType,
    );
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return { texture, min, max };
  }
}

/**
 * The pixels of an image, four bytes each, and which bytes are red and blue.
 *
 * Brave changes a few pixels that a page reads from a canvas, against fingerprinting. One step of
 * red is 256 m here, so that gives spikes in the ground. It leaves a VideoFrame alone.
 */
async function readPixels(image: ImageBitmap) {
  if ("VideoFrame" in globalThis) {
    const frame = new VideoFrame(image, { timestamp: 0 });
    try {
      const isBgr = frame.format?.startsWith("BGR");
      if (isBgr || frame.format?.startsWith("RGB")) {
        const data = new Uint8Array(frame.allocationSize());
        await frame.copyTo(data);
        return isBgr ? { data, red: 2, blue: 0 } : { data, red: 0, blue: 2 };
      }
    } finally {
      frame.close();
    }
  }
  // Not in older browsers, nor on pages without https
  const { width, height } = image;
  const context = new OffscreenCanvas(width, height).getContext("2d", {
    willReadFrequently: true,
  })!;
  context.drawImage(image, 0, 0);
  return { data: context.getImageData(0, 0, width, height).data, red: 0, blue: 2 };
}
