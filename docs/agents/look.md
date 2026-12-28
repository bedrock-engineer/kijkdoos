# The look and Giro3D

The look is Speckle's: light from a photo, one sun, soft shading in corners, and thin dark lines. The lines are what people like most.

- `js/src/look/speckle-*.ts` are Speckle's shaders, unchanged. `look.ts` wraps them, so that they stay easy to compare with Speckle's.
- Giro3D's map ignores the photo light and the tone mapping. So the exposure is high and the lights are weak, and an ambient light is there for the map only (`withoutAmbientLight` keeps it off everything else). Change one of them and you have to balance them all.
- `THREE.ColorManagement` is off, as in Speckle's viewer. That holds for the whole page.
- Tiles are decoded without web workers. In a bundle of one file a worker can't load, and Giro3D then waits for the map forever without an error.
- The shadow map is redrawn only when asked. Terrain that changes shape after that gets false stripes, so `elevation-loaded` asks for it.
- The lines and the shading fade with distance, or a neighbourhood far away turns black.
- Terrain tiles are read through a `VideoFrame`, not a canvas: Brave changes some pixels of a canvas that is read, and that gives spikes of 256 m. Check terrain changes in Brave too.
