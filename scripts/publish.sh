#!/usr/bin/env bash
# Commits dist/ as the whole tree of the `deploy` branch and pushes it (one commit per change).
# Uses plumbing so it works in this repo's own object format and never touches the work tree.
set -euo pipefail
cd "$(dirname "$0")/.."
branch="${DEPLOY_BRANCH:-deploy}"
[ -f dist/index.html ] || { echo "dist/ is missing; run scripts/build.sh first" >&2; exit 1; }

git fetch -q --depth=1 origin "$branch" 2>/dev/null || true
parent=$(git rev-parse -q --verify "refs/remotes/origin/$branch" || true)

export GIT_INDEX_FILE="$(mktemp -d)/index"
git --work-tree=dist add -A -f .
tree=$(git write-tree)
if [ -n "$parent" ] && [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
    echo "deploy: dist/ unchanged, nothing to push"
    exit 0
fi

src=$(git rev-parse --short HEAD)
commit=$(git -c user.name="github-actions[bot]" \
    -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit-tree "$tree" ${parent:+-p "$parent"} -m "deploy: build of $src")
if [ "${DRY_RUN:-0}" = "1" ]; then
    echo "deploy: dry run, would push $commit to $branch"
    git ls-tree -r --name-only "$commit"
    exit 0
fi
git push -q origin "$commit:refs/heads/$branch"
echo "deploy: pushed $commit ($src) to $branch"
