#!/usr/bin/env bash
# Deploy project_page to https://physicsru.github.io/two-hops-suffice/
set -euo pipefail
cd "$(dirname "$0")"

REPO_URL="${1:-https://github.com/physicsru/two-hops-suffice.git}"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git init -b main
fi

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REPO_URL"
else
  git remote add origin "$REPO_URL"
fi

git add -A
if ! git diff --cached --quiet; then
  git commit -m "Deploy project page: When Do Two Hops Suffice?"
fi

git branch -M main
git push -u origin main

echo ""
echo "Pushed to $REPO_URL (branch: main)."
echo "Enable GitHub Pages once at: https://github.com/physicsru/two-hops-suffice/settings/pages"
echo "  -> Source: Deploy from a branch -> Branch: main / (root) -> Save"
echo "Live URL: https://physicsru.github.io/two-hops-suffice/"
