# Comparing build times

For Sheaf's own benchmark, which times a synthetic blog, see
[`../bench.ts`](../bench.ts).

These scripts measure the comparison on the
[Performance](https://ianramosc.github.io/elm-sheaf/guide/performance/) page,
with [bench-framework-markdown](https://github.com/zachleat/bench-framework-markdown).

- `bench-sheaf.sh` is Sheaf's script for the harness, the counterpart of its
  `bench-eleventy.sh`, `bench-astro.sh` and `bench-hugo.sh`. It times a first
  build (no `elm-stuff/`), a clean build (`--clean`: `elm-stuff/` kept) or a
  warm one (`--warm`: `.sheaf/` kept).
- `published-package.ts` installs the checkout's Elm package into an
  `ELM_HOME` as if it had been published, so the site depends on it the way a
  released Sheaf's sites do. It copies the package only if the copy there
  differs. `bench-sheaf.sh` runs it before every build, and
  `bench.ts --published` uses it too.
- `run-comparison.sh` runs every tool at every size in one pass and appends
  each build's time and load average to `results.tsv`, with each build's
  output in `raw/`. A build that fails or prints no time gets no line, and the
  script exits with status 1 at the end.
- `compare-table.ts` prints the page's two comparison tables from
  `results.tsv`.

## How the comparison was run

- **Machine.** A MacBook Pro with an Apple M3 Max (12 performance and 4
  efficiency cores) and 48 GB of memory, running macOS 14.4.1, on mains
  power, in the automatic energy mode, with the browser closed.
- **Date.** 30 November 2026.
- **Versions.** Sheaf at commit `9174ac9`, run from source with Bun 1.4.5;
  Elm 0.19.3, the official universal binary; Node.js 24.22.3, which runs
  Eleventy and Astro through `npx`; Eleventy 3.1.8; Astro 7.4.13 with
  `@astrojs/mdx` 8.1.6; Hugo 0.171.0, the universal release binary. These
  were the current releases on the day.
- **Architectures.** Every tool ran as arm64, with no Rosetta: the shell was
  started with `arch -arm64`, Bun and Node.js are arm64 builds, and Elm and
  Hugo, universal binaries, ran their arm64 halves. Sheaf's script prints
  which half of Elm ran, and `hugo version` prints `darwin/arm64`.
- **Harness.** Commit `fbda1c1` of the harness, with its scripts unchanged.
  Only the versions of Eleventy and Astro in its `package.json` files were
  raised to the current releases; Hugo isn't pinned by the harness. Gatsby and
  Next.js, which the harness also has, weren't run.
- **Runs.** Each tool built 250 samples once untimed, to warm the disk
  cache, then made five timed builds at each size in a row. Sheaf's three
  kinds of build ran in one pass, then Eleventy, Astro and Hugo each in a
  pass of its own.
- **Sheaf's runs.** A first build removes `dist/`, `.sheaf/` and
  `elm-stuff/`. A clean build builds once untimed, removes `dist/` and
  `.sheaf/`, and times the next build. A warm build builds once untimed,
  removes `dist/` and times the next build. The samples have only a `title`,
  and Sheaf's posts need a `date`, so the script adds the same date to each
  sample as it copies it. The other tools get the samples unchanged.
- **Caches.** The harness removes the other tools' output, but not the caches
  they keep outside it, such as Astro's `.astro/` folder, which is why
  Sheaf's clean build keeps `elm-stuff/`.
- **Load.** The machine was kept awake with `caffeinate`, and a build during
  which it slept would have been run again; none did. Before each build, the
  script waited for the 1-minute load average to fall below 3, for up to 30
  minutes in all per pass. Every build started below 3: the load before each
  was between 1.92 and 2.99, with a median of 2.63.

## Running it yourself

You need Elm 0.19.3, Bun, Node.js, Hugo on your `PATH`, and a clone of this
repository with `bun install` run in `cli/`. On a Mac with Apple Silicon, run
everything from a native shell (`arch -arm64 /bin/bash`) with arm64 builds of
Bun and Node.js, so that no tool runs under Rosetta (see
[Elm on a Mac with Apple Silicon](https://ianramosc.github.io/elm-sheaf/guide/troubleshooting/#elm-on-a-mac-with-apple-silicon)),
and keep the Mac awake with `caffeinate -i`. The scripts start `bash` from
your `PATH`, so put a native one first: Homebrew's `/usr/local/bin/bash` on
an Intel install runs under Rosetta, and so does every universal binary it
starts, Elm and Hugo included. Sheaf's script prints which half of Elm ran,
and `hugo version` prints the architecture, so check both. Clone the
harness, change the versions of Eleventy and Astro in its `package.json` files
as below, and install them:

```diff
--- a/eleventy/package.json
+++ b/eleventy/package.json
-    "@11ty/eleventy": "3.0.0-alpha.10"
+    "@11ty/eleventy": "3.1.8"
--- a/astro-with-mdx/my-astro-site/package.json
+++ b/astro-with-mdx/my-astro-site/package.json
-    "@astrojs/mdx": "^2.3.1",
-    "astro": "^4.7.1"
+    "@astrojs/mdx": "^8.1.6",
+    "astro": "^7.4.13"
```

```sh
git clone https://github.com/zachleat/bench-framework-markdown
cd bench-framework-markdown
(cd eleventy && npm install)
(cd astro-with-mdx/my-astro-site && npm install)
```

Then, from the harness's folder, time each tool at a size:

```sh
./bench-eleventy.sh 1000
./bench-astro.sh 1000
./bench-hugo.sh 1000
path/to/elm-sheaf/cli/scripts/bench/bench-sheaf.sh 1000
path/to/elm-sheaf/cli/scripts/bench/bench-sheaf.sh 1000 --clean
path/to/elm-sheaf/cli/scripts/bench/bench-sheaf.sh 1000 --warm
```

Sheaf's script creates its site in `sheaf/site` the first time it runs, and
keeps the Elm package it installs (see `published-package.ts` above) in
`sheaf/elm-home`, which the build uses as `ELM_HOME`. It prints which `elm`
ran and as which architecture. Each script prints the `time` of its build and
the version of its tool.

To make every run of this page in one pass, run from the harness's folder:

```sh
caffeinate -i path/to/elm-sheaf/cli/scripts/bench/run-comparison.sh results
```

## Updating the page

After a run, from `cli/`, run
`bun scripts/bench/compare-table.ts <harness folder>/results/results.tsv`
and replace the two tables on the page with what it prints. Then update the
page's list of versions, machine and date, and the sentences that compare the
tools, which quote the numbers.
