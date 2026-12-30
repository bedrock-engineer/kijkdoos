# The look and Giro3D

The look is close to Speckle's: one sun, ambient light, soft shading in corners, and thin dark lines. The lines are what people like most.

- `js/src/look/speckle-*.ts` are Speckle's shaders, unchanged. `look.ts` wraps them, so that they stay easy to compare with Speckle's.
- Giro3D's map ignores the tone mapping. So the strength of the sun and the ambient light together sets how bright the map is, and the exposure then sets the models. Speckle's viewer lights with a photo instead of ambient light. That only shows on shiny and metal things, and everything here is matt.
- `THREE.ColorManagement` is off, as in Speckle's viewer. That holds for the whole page.
- Tiles are decoded without web workers. In a bundle of one file a worker can't load, and Giro3D then waits for the map forever without an error.
- The shadow map is redrawn only when asked. Terrain that changes shape after that gets false stripes, so `elevation-loaded` asks for it.
- The lines and the shading fade with distance, or a neighbourhood far away turns black.
- `js/src/parts-mesh.ts` keeps every shape on the graphics card once, and draws it in blocks of 16 triangles. The pictures the lines are made from have to do that too, so a new material that draws models needs its `CORNERS`. three.js's `BatchedMesh` shares shapes as well, but has a draw for every part: with 20,000 of them on an Intel Arc 140T, a picture took twice as long as with one big mesh, and with the blocks two thirds as long.
- Terrain tiles are read through a `VideoFrame`, not a canvas: Brave changes some pixels of a canvas that is read, and that gives spikes of 256 m. Check terrain changes in Brave too.
