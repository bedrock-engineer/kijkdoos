# Bumps the version on main, runs the checks, and after a yes commits, tags and pushes it. The tag
# makes GitHub publish it, on npm after a maintainer's approval.
set -eu

stop() {
  echo "Release stopped: $1" >&2
  exit 1
}

usage="just release <py or js> <patch, minor, major or a version like 0.2.0>"
case "$2" in
  patch | minor | major) ;;
  *[!0-9.]* | *.*.*.* | *..* | .* | *.) stop "$usage" ;;
  *.*.*) ;;
  *) stop "$usage" ;;
esac

case "$1" in
  py)
    name="kijkdoos on PyPI"
    files="python/pyproject.toml python/uv.lock"
    workflow=release-python.yml
    read_version() { (cd python && uv version --short); }
    case "$2" in
      *.*) set_version() { (cd python && uv version --no-sync --quiet "$1"); } ;;
      *) set_version() { (cd python && uv version --no-sync --quiet --bump "$1"); } ;;
    esac
    ;;
  js)
    name="@bedrock-engineer/kijkdoos on npm"
    files="js/package.json"
    workflow=release-js.yml
    read_version() { node -p "require('./js/package.json').version"; }
    set_version() { (cd js && npm version --no-git-tag-version "$1" > /dev/null); }
    npm view @bedrock-engineer/kijkdoos version > /dev/null 2>&1 ||
      stop "the first version on npm goes up by hand, see docs/agents/release.md"
    ;;
  *) stop "$usage" ;;
esac

[ "$(git branch --show-current)" = main ] || stop "switch to main first"
[ -z "$(git status --porcelain --untracked-files=no)" ] || stop "there are uncommitted changes"
git fetch --quiet --tags origin main
start=$(git rev-parse HEAD)
[ "$start" = "$(git rev-parse origin/main)" ] || stop "main is not the same as on GitHub, pull first"

# From here a release that stops puts the old version back
trap 'git checkout --quiet "$start" -- $files' EXIT
trap 'exit 130' HUP INT TERM
old=$(read_version)
set_version "$2"
version=$(read_version)
tag="$1-$version"
[ "$version" != "$old" ] || stop "$version is the version already"
[ -z "$(git tag --list "$tag")" ] || stop "$tag exists already"

just check

echo
echo "This publishes $name, version $version (now $old)."
last=$(git describe --tags --abbrev=0 --match "$1-*" 2> /dev/null || true)
if [ -n "$last" ]; then
  echo "New since $last:"
  git --no-pager log --no-merges --format="  %h %s" "$last..$start"
fi
printf "Publish it? A version can't be taken back. [y/N] "
read -r answer || true
[ "$answer" = y ] || [ "$answer" = Y ] || stop "nothing is published"

git commit --quiet --message "Release $tag" -- $files
git tag "$tag"
# Both or neither, so that a tag never lacks its commit
git push --atomic origin main "refs/tags/$tag" || {
  git tag --delete "$tag" > /dev/null
  git reset --quiet --soft "$start"
  stop "GitHub didn't take it, so nothing is published"
}
trap - EXIT
echo "GitHub works on it now: https://github.com/bedrock-engineer/kijkdoos/actions/workflows/$workflow"
if [ "$1" = js ]; then
  echo "Then approve it under Staged Packages on https://www.npmjs.com"
fi
