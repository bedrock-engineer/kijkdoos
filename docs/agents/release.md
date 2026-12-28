# Releases

The npm and the PyPI package have their own versions. `just release js` and `just release py` tag the version on `main`, as `js-0.1.0` or `py-0.1.0`. The tag starts `release-js.yml` or `release-python.yml`, which publishes at once.

1. Change `version` in `js/package.json`, or run `uv version <version>` in `python/`, in a pull request.
2. After the merge, on an up-to-date `main`: `just release js` or `just release py`. It runs the checks, shows what it publishes, and asks before it pushes the tag.

- For a dry run on GitHub, run the workflow by hand: `gh workflow run release-js.yml` or `gh workflow run release-python.yml`. It builds and publishes nothing.
- The Python package has the widget in it, so a change in `js/` needs a new version of both.
- Pages that use the npm package bring their own three.js and Giro3D. The widget has them inside, so its licenses go into the wheel as `static/widget-licenses.md`, which `pnpm build:widget` writes.
- npm only trusts a workflow for a package that exists, and forgets a trust that isn't used within 2 days. So the first version goes up by hand, and the trust is set up right before the second.
- `js/README.md` and `python/README.md` are the pages on npm and PyPI. Their links and pictures have full addresses.
