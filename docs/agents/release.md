# Releases

The npm and the PyPI package have their own versions. A tag publishes: `js-0.1.0` runs `release-js.yml`, and `py-0.1.0` runs `release-python.yml`. Running a workflow by hand is a dry run.

1. Change `version` in `js/package.json`, or run `uv version <version>` in `python/`, in a pull request.
2. Do a dry run on `main`: `gh workflow run release-js.yml` or `gh workflow run release-python.yml`.
3. Tag the commit on `main` and push the tag: `git tag py-0.1.0 && git push origin py-0.1.0`.

- The Python package has the widget in it, so a change in `js/` needs a new version of both.
- Pages that use the npm package bring their own three.js and Giro3D. The widget has them inside, so its licenses go into the wheel as `static/widget-licenses.md`, which `pnpm build:widget` writes.
- npm only trusts a workflow for a package that exists, and forgets a trust that isn't used within 2 days. So the first version goes up by hand, and the trust is set up right before the second.
- `js/README.md` and `python/README.md` are the pages on npm and PyPI. Their links and pictures have full addresses.
