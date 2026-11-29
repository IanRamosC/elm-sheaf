#!/usr/bin/env bash
# Times a Sheaf build of the Markdown samples in
# https://github.com/zachleat/bench-framework-markdown, the way that harness's
# bench-*.sh scripts time other generators. Run it from a clone of the harness:
#
#     path/to/sheaf/cli/scripts/bench/bench-sheaf.sh 1000           # first build
#     path/to/sheaf/cli/scripts/bench/bench-sheaf.sh 1000 --clean   # elm-stuff/ kept
#     path/to/sheaf/cli/scripts/bench/bench-sheaf.sh 1000 --warm    # .sheaf/ kept
#
# The site depends on the Elm package as a released Sheaf's sites do. Before
# each run, published-package.ts installs the package from the checkout this
# script belongs to into sheaf/elm-home, which the build uses as ELM_HOME. The
# first run creates a starter site in sheaf/site. The samples have only a
# title, and Sheaf's posts need a date, so each one gets the same date as it is
# copied.
#
# A first build removes dist/, .sheaf/ and elm-stuff/, as a fresh clone of a
# site starts, so Elm also asks package.elm-lang.org for news of its packages.
# A clean build builds once untimed, then removes dist/ and .sheaf/ and times
# the next build, which compiles the site's Elm with elm-stuff/ in place, as
# the harness keeps the other tools' caches. A warm run builds once untimed,
# then removes only dist/, so the timed build reuses the compiled Elm in
# .sheaf/.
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

elm_home="$PWD/sheaf/elm-home"
bun "$repo/cli/scripts/bench/published-package.ts" "$elm_home"
export ELM_HOME="$elm_home"
# A site made by an older version of this script compiles the package from source.
if ! grep -qs '"ianramosc/elm-sheaf"' sheaf/site/elm.json; then
  rm -rf sheaf/site
  "${sheaf[@]}" init sheaf/site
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

# The elm Sheaf runs: the site's own, or else the first on PATH.
elm_binary() {
  if [ -x node_modules/.bin/elm ]; then
    echo "$PWD/node_modules/.bin/elm"
  else
    command -v elm
  fi
}

# The binary's architectures, and the one it ran as. On a Mac, a binary with
# an arm64 slice runs as arm64 unless Bun was started under Rosetta, which
# starts the x86_64 slice of a universal binary.
elm_architecture() {
  local binary slices started
  binary=$(elm_binary)
  if [ "$(uname)" != Darwin ]; then
    echo "$(file -b "$binary"), run as $(uname -m)"
    return
  fi
  slices=$(lipo -archs "$binary" 2>/dev/null || echo unknown)
  started=$(bun -e \
    'console.log(Bun.spawnSync(["/usr/bin/arch"]).stdout.toString().trim())')
  if [[ " $slices " == *" arm64 "* ]] &&
    { [ "$started" = arm64 ] || [[ " $slices " != *" x86_64 "* ]]; }; then
    echo "slices: $slices, run as arm64"
  elif [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then
    echo "slices: $slices, run as x86_64 (Rosetta)"
  else
    echo "slices: $slices, run as x86_64"
  fi
}

case $mode in
  --clean)
    "${sheaf[@]}" build >/dev/null
    rm -rf dist .sheaf
    echo "[bench] Untimed build complete"
    ;;
  --warm)
    "${sheaf[@]}" build >/dev/null
    rm -rf dist
    echo "[bench] Warm-up build complete"
    ;;
esac

time "${sheaf[@]}" build
echo "[bench] Build complete $count pages"

echo "[bench] Framework version"
echo "sheaf $(git -C "$repo" describe --always --dirty), bun $(bun --version)"
echo "elm $("$(elm_binary)" --version) at $(elm_binary), $(elm_architecture)"

rm -f content/posts/*.md
echo "[bench] Posts cleanup complete"
