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
    const context = new OffscreenCanvas(width, height).getContext("2d", {
      willReadFrequently: true,
    })!;
    context.drawImage(image, 0, 0);
    image.close();
    const { data } = context.getImageData(0, 0, width, height);
    const elevations = new Float32Array(2 * width * height);
    let [min, max] = [Infinity, -Infinity];
    for (let i = 0; i < width * height; i++) {
      const elevation = data[4 * i] * 256 + data[4 * i + 1] + data[4 * i + 2] / 256 - 32768;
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
