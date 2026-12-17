#!/usr/bin/env bash
# Put the game online on GitHub Pages: build the web version and push it to the gh-pages branch
# of github.com/djasperking/stack-fort. The working copy's own branch is never touched: the
# built files are committed from a throwaway folder.
set -euo pipefail
cd "$(dirname "$0")"
REPO="${REPO:-https://github.com/djasperking/stack-fort.git}"

npm run build:web
OUT="$(mktemp -d)"
cp -r dist/. "$OUT/"
touch "$OUT/.nojekyll"
cd "$OUT"
git init -q -b gh-pages
git config user.name "$(git -C "$OLDPWD" config user.name)"
git config user.email "$(git -C "$OLDPWD" config user.email)"
git add -A
git commit -q -m "Stack Fort web build $(date -u +%Y-%m-%dT%H:%MZ)"
git push -f "$REPO" gh-pages
echo "Pushed. Live at https://djasperking.github.io/stack-fort/ once GitHub Pages has built it."
