# kijkdoos

A 3D viewer for georeferenced geometry and its properties, for web pages and marimo notebooks. `js/` is the npm package `@bedrock-engineer/kijkdoos`, on Giro3D and three.js; `js/example/` is a page with the building Sixty5, beside a MapLibre map of the footprints of what is selected. It is published at https://bedrock-engineer.github.io/kijkdoos/ on every push to `main`. `python/` is the package `kijkdoos`, an anywidget around the viewer that takes a polars DataFrame or a glb; its browser side is `js/src/widget.ts`. Only its tests and example use bimpolars.

## Checks

These pass on every commit, in `js/`:

```sh
pnpm build
pnpm typecheck
pnpm test
pnpm lint
pnpm format:check
```

And these in `python/`, after `pnpm build:widget` in `js/`:

```sh
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
```

## Rules

- Use the terms in [GLOSSARY.md](GLOSSARY.md) in code, docs and commits, and add a term there only once its meaning is settled.
- Keep the README and this file concise: a line goes in when a reader needs it and can't see it in the code.
- Check a change you can see with a screenshot of the example. Unit tests are for logic.
- `pnpm picture` in `js/` takes the picture in the READMEs again, from the published page. Look at it before you commit it.
- Compare buildings with their footprints on the map after a change to coordinates: in the example, the PSV stadium stands south of the railway.
- Rules for one area go in `docs/agents/<area>.md`, with a line here that says when to read it.

## Docs

- [The look and Giro3D](docs/agents/look.md): read it before you change the light, the lines, the shading, or how the map is drawn.
- [Releases](docs/agents/release.md): read it before you change a version, the packaging or the release workflows.
