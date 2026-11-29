#!/usr/bin/env bash
# Times Sheaf, Eleventy, Astro and Hugo with the harness in
# https://github.com/zachleat/bench-framework-markdown, and appends one line
# per build to results.tsv in the output folder. Run it from a clone of the
# harness:
#
#     path/to/sheaf/cli/scripts/bench/run-comparison.sh <output folder>
#
# It makes one pass: each tool in turn builds 250 files once untimed, then
# runs 1 to 5 at every size. TOOLS, SIZES and RUNS narrow what runs, and
# WARMUP names the untimed build. Before each build it waits for the
# 1-minute load average to fall below 3, and it records the load either way.
# Each tool waits only until QUIET_WAIT seconds (by default 1800) after it
# starts, with its build times counted; after that, its builds run without
# waiting. A build during which the Mac slept is run again, up to six
# times. A build that fails, prints no time or never runs without a sleep gets
# no line in results.tsv, and the script then exits with status 1 once it has
# run the rest.
#
# compare-table.ts turns results.tsv into the tables of the Performance page.
set -uo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: $0 <output folder>" >&2
  exit 2
fi
out=$1
adapter="$(cd "$(dirname "$0")" && pwd)/bench-sheaf.sh"
tools=${TOOLS:-"sheaf-first sheaf-clean sheaf-warm eleventy astro hugo"}
sizes=${SIZES:-"250 500 1000 2000 4000"}
runs=${RUNS:-"1 2 3 4 5"}
quiet_wait=${QUIET_WAIT:-1800}
results="$out/results.tsv"

mkdir -p "$out/raw"
if [ ! -f "$results" ]; then
  printf 'tool\tsize\trun\treal_s\tload1_before\tload1_after\twaited_s\tstarted\n' >"$results"
fi

skipped=0

load1() {
  if [ -r /proc/loadavg ]; then
    awk '{ print $1 }' /proc/loadavg
  else
    sysctl -n vm.loadavg | awk '{ print $2 }'
  fi
}

# When the Mac last woke from sleep; empty where the system doesn't say.
woke_at() { sysctl -n kern.waketime 2>/dev/null | awk '{ print $4 }'; }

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
    sheaf-first) bash "$adapter" "$2" ;;
    sheaf-clean) bash "$adapter" "$2" --clean ;;
    sheaf-warm) bash "$adapter" "$2" --warm ;;
    *) bash "./bench-$1.sh" "$2" ;;
  esac
}

run_one() { # tool size run
  local log="$out/raw/$1-$2-$3.log" waited before after woke started status
  local seconds="" attempt
  for attempt in 1 2 3 4 5 6; do
    waited=$(wait_for_quiet)
    before=$(load1)
    woke=$(woke_at)
    started=$(date '+%Y-%m-%dT%H:%M:%S')
    build "$1" "$2" >"$log" 2>&1
    status=$?
    after=$(load1)
    if [ "$(woke_at)" = "$woke" ]; then
      seconds=$(awk '/^real/ { split($2, t, "m"); sub("s", "", t[2]); print t[1] * 60 + t[2] }' "$log")
      break
    fi
    echo "$1 $2 #$3: the Mac slept during attempt $attempt; running it again"
    mv "$log" "$log.slept-$attempt"
  done
  if [ -z "$seconds" ] || [ "$status" -ne 0 ]; then
    if [ ! -f "$log" ]; then
      echo "$1 $2 #$3: skipped, the Mac slept during every attempt" >&2
    elif [ "$status" -ne 0 ]; then
      echo "$1 $2 #$3: skipped, the build failed with status $status (see $log)" >&2
    else
      echo "$1 $2 #$3: skipped, the build printed no time (see $log)" >&2
    fi
    skipped=$((skipped + 1))
    return
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$1" "$2" "$3" "$seconds" "$before" "$after" "$waited" "$started" >>"$results"
  echo "$1 $2 #$3: ${seconds}s (load $before, then $after; waited ${waited}s)"
}

for tool in $tools; do
  quiet_until=$(($(date +%s) + quiet_wait))
  run_one "$tool" 250 "${WARMUP:-warmup}"
  for size in $sizes; do
    for run in $runs; do run_one "$tool" "$size" "$run"; done
  done
done

if [ "$skipped" -gt 0 ]; then
  echo "$skipped builds were skipped; see the messages above." >&2
  exit 1
fi
