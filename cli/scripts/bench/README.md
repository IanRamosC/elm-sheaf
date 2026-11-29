# Comparing build times

For Sheaf's own benchmark, which times a synthetic blog, see
[`../bench.ts`](../bench.ts).

These scripts measure the comparison on the
[Performance](../../../docs/content/guide/performance.md) page, with
[bench-framework-markdown](https://github.com/zachleat/bench-framework-markdown).

- `bench-sheaf.sh` is Sheaf's script for the harness, the counterpart of its
  `bench-eleventy.sh`, `bench-astro.sh` and `bench-hugo.sh`. It times a first
  build (no `elm-stuff/`), a clean build (`--clean`: `elm-stuff/` kept) or a
  warm one (`--warm`: `.sheaf/` kept).
- `published-package.ts` installs the checkout's Elm package into an
  `ELM_HOME` as if it had been published, so the site depends on it the way a
  released Sheaf's sites do. `bench-sheaf.sh` runs it before every build, and
  `bench.ts --published` uses it too.
- `run-comparison.sh` runs every tool at every size in one pass and appends
  each build's time and load average to `results.tsv`, with each build's
  output in `raw/`. A build that fails or prints no time gets no line, and the
  script exits with status 1 at the end.
- `compare-table.ts` prints the page's two comparison tables from
  `results.tsv`.

To measure again:

1. Clone the harness, raise the versions in `eleventy/package.json` and
   `astro-with-mdx/my-astro-site/package.json` to the current releases, and
   run `npm install` in both folders. Put the current Hugo release on your
   `PATH`.
2. From the harness's folder, run
   `caffeinate -i path/to/sheaf/cli/scripts/bench/run-comparison.sh <output folder>`.
   `caffeinate` keeps the Mac awake; on a Mac with Apple Silicon, also start it
   from a native shell (`arch -arm64 /bin/bash`) so that no tool runs under
   Rosetta.
3. From `cli/`, run `bun scripts/bench/compare-table.ts <output folder>/results.tsv`
   and replace the two tables on the page with what it prints.
4. Update the page's list of versions, machine and date, and the sentences
   that compare the tools, which quote the numbers.
