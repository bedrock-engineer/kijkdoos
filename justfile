# Two toolchains: pnpm for js/, and uv for python/, which has the widget from js/ inside.
# `just` lists the recipes. GitHub's checks run the same ones.
#
# Recipes run in sh (Git Bash on Windows).

# List the recipes
default:
    @just --list --unsorted

# Install everything for JavaScript and Python
setup: setup-js setup-py

[private]
[working-directory('js')]
setup-js:
    pnpm install --frozen-lockfile

[private]
[working-directory('python')]
setup-py:
    uv sync --locked

# Build the npm package, and the widget into the Python package
build: build-package build-widget

[private]
[working-directory('js')]
build-package:
    pnpm build

[private]
[working-directory('js')]
build-widget:
    pnpm build:widget

# Build, then run lint, types and tests for both
check: check-js check-py

[private]
[working-directory('js')]
check-js: build-package
    pnpm typecheck
    pnpm lint
    pnpm format:check
    pnpm test

[private]
[working-directory('python')]
check-py: build-widget
    uv run ruff check
    uv run ruff format --check
    uv run mypy
    uv run pytest

# Format both
format:
    cd js && pnpm format
    cd python && uv run ruff format

# Open the example page, with live reload
[working-directory('js')]
dev:
    [ -f example/public/sixty5.json ] || just example-data
    pnpm dev --open

# Open the example notebook in marimo
[working-directory('python')]
notebook: build-widget
    uv run marimo edit examples/sixty5.py

# Make the data of the example page again; the script needs the Python package, with the widget
[working-directory('js')]
example-data: build-widget
    uv run example/sixty5.py

# Build the example page into js/example/dist, as GitHub Pages does
[working-directory('js')]
example: example-data
    pnpm build:example

# Take the picture in the READMEs again, from the published page
[working-directory('js')]
picture:
    [ -n "${PICTURE_BROWSER:-}" ] || pnpm exec playwright-core install chromium
    pnpm picture

# Bump, check and publish `py` or `js` from main: `just release py patch`, or minor, major or 0.2.0
release package bump:
    @sh scripts/release.sh {{ quote(package) }} {{ quote(bump) }}
