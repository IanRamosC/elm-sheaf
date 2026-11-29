#!/usr/bin/env bash
# Times a Sheaf build of the Markdown samples in
# https://github.com/zachleat/bench-framework-markdown, the way that harness's
# bench-*.sh scripts time other generators. Run it from a clone of the harness:
#
#     path/to/sheaf/cli/scripts/bench/bench-sheaf.sh 1000          # cold
#     path/to/sheaf/cli/scripts/bench/bench-sheaf.sh 1000 --warm   # .sheaf/ kept
#
# The first run creates a starter site in sheaf/site with `sheaf init --local`,
# using the checkout this script belongs to. The samples have only a title, and
# Sheaf's posts need a date, so each one gets the same date as it is copied.
#
# A cold run removes dist/, .sheaf/ and elm-stuff/ first, as the harness
# removes the other tools' output, so Sheaf compiles the site's Elm each time.
# A warm run builds once untimed, then removes only dist/, so the timed build
# reuses the compiled Elm in .sheaf/.
set -euo pipefail

repo="$(cd "$(dirname "$0")/../../.." && pwd)"
sheaf=(bun "$repo/cli/src/index.ts")
count="${1:-1000}"
mode="${2:-}"
samples="$PWD/_markdown-samples/$count"

if [ ! -d "$samples" ]; then
  echo "No samples in $samples: run this from the harness's folder." >&2
  exit 2
fi

if [ ! -d sheaf/site ]; then
  "${sheaf[@]}" init sheaf/site --local "$repo"
fi
cd sheaf/site

rm -rf dist .sheaf elm-stuff
rm -f content/posts/*.md
echo "[bench] Clean complete"

for sample in "$samples"/*.md; do
  awk 'NR == 1 { print; print "date: 2024-01-01"; next } { print }' \
    "$sample" >"content/posts/$(basename "$sample")"
done
echo "[bench] Setup complete $count pages"

if [ "$mode" = "--warm" ]; then
  "${sheaf[@]}" build >/dev/null
  rm -rf dist
  echo "[bench] Warm-up build complete"
fi

time "${sheaf[@]}" build
echo "[bench] Build complete $count pages"

echo "[bench] Framework version"
echo "sheaf $(git -C "$repo" rev-parse --short HEAD), bun $(bun --version)"

rm -f content/posts/*.md
echo "[bench] Posts cleanup complete"
