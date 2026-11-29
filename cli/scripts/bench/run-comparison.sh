#!/usr/bin/env bash
# Times Sheaf, Eleventy, Astro and Hugo with the harness in
# https://github.com/zachleat/bench-framework-markdown, and appends one line
# per build to results.tsv in the output folder. Run it from a clone of the
# harness:
#
#     path/to/sheaf/cli/scripts/bench/run-comparison.sh <output folder>
#
# TOOLS, SIZES and RUNS choose what runs (by default every tool, every size,
# runs 1 to 5); WARMUP names the untimed first build of each tool. Before each
# build it waits, until QUIET_UNTIL (seconds since the epoch, by default 30
# minutes from now), for the 1-minute load average to fall below 3, and it
# records the load either way. A build during which the Mac slept is run again.
#
# compare-table.ts turns results.tsv into the tables of the Performance page.
set -uo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: $0 <output folder>" >&2
  exit 2
fi
out=$1
adapter="$(cd "$(dirname "$0")" && pwd)/bench-sheaf.sh"
tools=${TOOLS:-"sheaf-cold sheaf-clean sheaf-warm eleventy astro hugo"}
sizes=${SIZES:-"250 500 1000 2000 4000"}
runs=${RUNS:-"1 2 3 4 5"}
quiet_until=${QUIET_UNTIL:-$(($(date +%s) + 1800))}
results="$out/results.tsv"

mkdir -p "$out/raw"
if [ ! -f "$results" ]; then
  printf 'tool\tsize\trun\treal_s\tload1_before\tload1_after\twaited_s\tstarted\n' >"$results"
fi

load1() { sysctl -n vm.loadavg | awk '{ print $2 }'; }
woke_at() { sysctl -n kern.waketime | awk '{ print $4 }'; }

# Prints how many seconds it waited.
wait_for_quiet() {
  local waited=0
  while awk -v load="$(load1)" 'BEGIN { exit !(load >= 3) }' &&
    [ "$(date +%s)" -lt "$quiet_until" ]; do
    sleep 15
    waited=$((waited + 15))
  done
  echo "$waited"
}

build() { # tool size
  case $1 in
    sheaf-cold) bash "$adapter" "$2" ;;
    sheaf-clean) bash "$adapter" "$2" --clean ;;
    sheaf-warm) bash "$adapter" "$2" --warm ;;
    *) bash "./bench-$1.sh" "$2" ;;
  esac
}

run_one() { # tool size run
  local log="$out/raw/$1-$2-$3.log" waited before after woke started seconds
  for attempt in 1 2 3 4 5 6; do
    waited=$(wait_for_quiet)
    before=$(load1)
    woke=$(woke_at)
    started=$(date '+%Y-%m-%dT%H:%M:%S')
    build "$1" "$2" >"$log" 2>&1
    after=$(load1)
    [ "$(woke_at)" = "$woke" ] && break
    echo "$1 $2 #$3: the Mac slept during attempt $attempt; running it again"
    mv "$log" "$log.slept-$attempt"
  done
  seconds=$(awk '/^real/ { split($2, t, "m"); sub("s", "", t[2]); print t[1] * 60 + t[2] }' "$log")
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$1" "$2" "$3" "$seconds" "$before" "$after" "$waited" "$started" >>"$results"
  echo "$1 $2 #$3: ${seconds}s (load $before, then $after; waited ${waited}s)"
}

for tool in $tools; do
  run_one "$tool" 250 "${WARMUP:-warmup}"
  for size in $sizes; do
    for run in $runs; do run_one "$tool" "$size" "$run"; done
  done
done
