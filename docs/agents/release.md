# Releases

The npm and the PyPI package have their own versions. On an up-to-date `main`:

```sh
just release py patch  # or minor, major, or a version like 0.2.0
just release js patch
```

It changes the version, runs the checks, shows what is new, and asks. Then it pushes a commit with the version and a tag like `py-0.1.0` to `main`. The tag starts a workflow:

- `release-python.yml` publishes to PyPI at once.
- `release-js.yml` puts the version in npm's [staging area](https://docs.npmjs.com/staged-publishing). It is public once a maintainer approves it with 2FA, under Staged Packages on npmjs.com or with `npm stage approve <stage-id>`. The GitHub release is there before that.

Good to know:

- Below 1.0, `patch` is for fixes, and `minor` for new features and for changes that break someone's code.
- For a dry run on GitHub, run the workflow by hand: `gh workflow run release-js.yml` or `gh workflow run release-python.yml`. It builds and publishes nothing.
- The Python package has the widget in it, so a change in `js/` needs a new version of both.
- Pages that use the npm package bring their own three.js and Giro3D. The widget has them inside, so its licenses go into the wheel as `static/widget-licenses.md`, which `pnpm build:widget` writes.
- npm only trusts a workflow for a package that exists. Leave "Allow npm publish" off there, so that the workflow can only stage. npm forgets a trust that isn't used within 2 days. So the first version goes up by hand, and the trust is set up right before the second.
- `js/README.md` and `python/README.md` are the pages on npm and PyPI. Their links and pictures have full addresses.
