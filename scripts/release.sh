# Tags the version on main, after the checks and a yes. The tag makes GitHub publish it.
set -eu

stop() {
  echo "Release stopped: $1" >&2
  exit 1
}

case "$1" in
  py)
    name="kijkdoos on PyPI"
    version=$(cd python && uv version --short)
    workflow=release-python.yml
    ;;
  js)
    name="@bedrock-engineer/kijkdoos on npm"
    version=$(node -p "require('./js/package.json').version")
    workflow=release-js.yml
    npm view @bedrock-engineer/kijkdoos version > /dev/null 2>&1 ||
      stop "the first version on npm goes up by hand, see docs/agents/release.md"
    ;;
  *) stop "choose a package: just release py, or just release js" ;;
esac
tag="$1-$version"

[ "$(git branch --show-current)" = main ] || stop "switch to main first"
[ -z "$(git status --porcelain --untracked-files=no)" ] || stop "there are uncommitted changes"
git fetch --quiet --tags origin main
commit=$(git rev-parse HEAD)
[ "$commit" = "$(git rev-parse origin/main)" ] || stop "main is not the same as on GitHub, pull first"
[ -z "$(git tag --list "$tag")" ] ||
  stop "$tag exists already, so change the version in a pull request first"

just check

echo
echo "This publishes $name, version $version:"
git --no-pager log -1 --format="  %h %s" "$commit"
last=$(git describe --tags --abbrev=0 --match "$1-*" 2> /dev/null || true)
[ -z "$last" ] || echo "  $(git rev-list --count --no-merges "$last..$commit") commits after $last"
printf "Publish it? A version can't be taken back. [y/N] "
read -r answer
[ "$answer" = y ] || [ "$answer" = Y ] || stop "nothing is published"

git tag "$tag" "$commit"
git push origin "refs/tags/$tag" || {
  git tag --delete "$tag"
  stop "the tag didn't reach GitHub"
}
echo "GitHub publishes it now: https://github.com/bedrock-engineer/kijkdoos/actions/workflows/$workflow"
