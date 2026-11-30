---
title: Performance
section: About
order: 2
description: What Sheaf does on each build, how long builds take, and how those times compare with Eleventy, Astro and Hugo.
---

This page gives Sheaf's build times as measured, the method behind them, and
the commands to measure them again. A 500-post blog made from the starter
builds in 0.62 s when nothing needs compiling, 0.68 s clean and 1.77 s from a
fresh clone ([Sheaf's own benchmark](#sheafs-own-benchmark)). Hugo builds the
same Markdown faster than Sheaf at every size. Eleventy is faster than a first Sheaf build at every
size, than a clean one from 500 files up, and than a warm one from 1,000 files
up; at 500 files it and a warm Sheaf build are level. The comparison below has
the numbers.

## What a build does

Every `sheaf build` reads all the content, parses and renders every page, and
writes all of `dist/`. Nothing is rendered incrementally: changing one post
re-renders the whole site, and a build takes about as long as the one before.

What a build can skip is the Elm compiler. Sheaf keeps the compiled site in
`.sheaf/` (see [the `.sheaf/` folder](cli.md#the-sheaf-folder)) and runs
`elm make` again only when something the compiler reads has changed: an `.elm`
file in the source directories of `elm.json`, a module Sheaf generates in
`.sheaf/gen/`, `elm.json` itself, the Elm version, the version of Sheaf, the
version of the protocol between Sheaf and its Elm package, or whether the
build uses `--optimize`. So a build after editing a document compiles
nothing, and a build after editing a template compiles once. Adding, removing
or renaming a document changes the generated modules, so that build compiles
once too. The Elm version is remembered in `.sheaf/` as well, so a build that
skips the compiler doesn't start Elm at all.

The other steps are made to take less time:

- Elm's runtime is started with a 16 MB allocation area per core
  (`GHCRTS=-A16m`). Elm 0.19.3 asks for 128 MB per core, and setting that up
  took about 0.1 s each time Elm started, longer than compiling a small site.
- The pages a link can point to are gathered once per build, not once per
  document, HTML escaping takes fewer steps, and grouping documents by tag no
  longer slows down with the square of the number of documents that share a
  tag.
- A site of 200 documents or more has its Markdown parsed on up to four cores.
- `dist/` is written four files at a time.

In this page, a *first build* starts without `elm-stuff/` or `.sheaf/`, as a
fresh clone of a site does. Elm then asks package.elm-lang.org whether its
packages have news, which can't be skipped and is most of the 0.7 s a first
build took here beyond a clean one. A *clean build* keeps `elm-stuff/` but not
`.sheaf/`, so it compiles the site's Elm with Elm's own cache in place. A
*warm* build has `.sheaf/` from an earlier build, so it compiles nothing.

## Seeing where the time goes

`sheaf build --timings` prints how long each step took. This is a warm build
of a 500-post site, made by `cli/scripts/bench.ts` as described below:

```text
Built 663 pages in 0.6s

Read content             101 ms
Parse Markdown           113 ms
Highlight code            14 ms
Images and static files    8 ms
Compile Elm (cached)       3 ms
Render                   291 ms
Write dist/               45 ms
Total                    574 ms
```

On a first or clean build the compile step is `Compile Elm` instead.
[Build timings](cli.md#build-timings) explains each step.

## Sheaf's own benchmark

`cli/scripts/bench.ts` creates a starter site in a temporary folder, adds
posts with tags, a code block, a list and an excerpt, then runs a first build
(without `elm-stuff/`), a clean build (with `elm-stuff/`, without `.sheaf/`)
and five warm ones. With `--published`, the site depends on the Elm package
installed as if it had been published, as a released Sheaf's sites do, instead
of compiling the package's modules as its own. From `cli/` in a clone of this
repository:

```sh
bun scripts/bench.ts --posts 500 --runs 5 --published
bun scripts/bench.ts --posts 4000 --runs 5 --published
```

| Posts | Pages written | First build | Clean build | Warm build (median of 5) |
|---:|---:|---:|---:|---:|
| 500 | 663 | 1.77 s | 0.68 s | 0.62 s |
| 4,000 | 5,213 | 4.48 s | 3.59 s | 3.77 s |

At 4,000 posts the warm build spends 1.8 s rendering, 0.8 s writing `dist/`,
0.6 s reading content and 0.5 s parsing Markdown. The first and clean builds
are a single run each, and at 4,000 posts the clean one came out faster than
the warm median. CI runs the 500-post benchmark on Ubuntu and prints the
times, without failing on them. The times above are from the machine and the
day of the comparison below. Both commands were run twice: the first time
they started at a 1-minute load average of 7.8 and 8.2, so they were run
again once it had fallen, and the table has the second runs, which started
at 2.7 and 2.9.

## Compared with Eleventy, Astro and Hugo

[bench-framework-markdown](https://github.com/zachleat/bench-framework-markdown)
is Zach Leatherman's harness for timing how fast site generators build
Markdown. It has 250, 500, 1,000, 2,000 and 4,000 sample files, each with a
title and a few paragraphs, and a script per tool that clears the tool's
output, copies the samples in and times one build. Sheaf's script is
[`cli/scripts/bench/bench-sheaf.sh`](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/scripts/bench/bench-sheaf.sh).

Each time is the median of five runs, in seconds, measured with the shell's
`time`. Sheaf has three rows, a first, a clean and a warm build, as defined
[above](#what-a-build-does). The versions, the machine and the date are under
[How the comparison was run](#how-the-comparison-was-run).

| Files | Sheaf, first build | Sheaf, clean build | Sheaf, warm | Eleventy | Astro | Hugo |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 250 | 1.07 | 0.36 | 0.29 | 0.36 | 0.84 | 0.08 |
| 500 | 1.16 | 0.49 | 0.42 | 0.41 | 1.15 | 0.12 |
| 1,000 | 1.43 | 0.77 | 0.69 | 0.56 | 1.80 | 0.20 |
| 2,000 | 1.88 | 1.24 | 1.14 | 0.82 | 3.36 | 0.35 |
| 4,000 | 2.79 | 2.13 | 2.03 | 1.51 | 7.39 | 0.69 |

The tools don't write the same site. Sheaf builds the starter, which writes,
besides the posts, a paginated home page, an archive, an about page, RSS and
Atom feeds and a sitemap, and checks every link: 4,404 pages for 4,000 files.
The harness's Eleventy, Astro and Hugo sites write the posts with little or no
layout around them, as the harness has them.

Where the other tools are faster:

- Hugo is faster than Sheaf at every size, in every kind of build: 0.69 s
  for 4,000 files, against 2.03 s for Sheaf's warm build.
- Eleventy is faster than a first Sheaf build at every size, than a clean one
  from 500 files up (at 250 files both take 0.36 s), and than a warm one from
  1,000 files up. At 250 files a warm Sheaf build takes 0.29 s against
  Eleventy's 0.36 s, and at 500 files the two are within 0.01 s. At 4,000
  files Eleventy takes about three quarters of the time of Sheaf's warm
  build.
- Astro is faster than a first Sheaf build at 250 files, and the two are
  within 0.01 s at 500. From 1,000 files up a first Sheaf build is faster, and
  a clean or warm one is faster at every size.

A first Sheaf build takes about 1 s even for 250 files, most of it Elm asking
package.elm-lang.org for news of its packages, as described above. A clean
build of 250 files takes 0.36 s, of which compiling the site's Elm is less
than 0.1 s.

### How the comparison was run

- **Machine.** A MacBook Pro with an Apple M3 Max (12 performance and 4
  efficiency cores) and 48 GB of memory, running macOS 14.4.1, on battery,
  in the automatic energy mode.
- **Date.** 29 November 2026.
- **Versions.** Sheaf at commit `6274691`, run from source with Bun 1.4.5;
  Elm 0.19.3, the official universal binary; Node.js 24.22.0, which runs
  Eleventy and Astro through `npx`; Eleventy 3.1.8; Astro 7.4.13 with
  `@astrojs/mdx` 8.1.6; Hugo 0.170.1, the universal release binary. These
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
  kinds of build and Eleventy ran in one pass. Hugo, then Astro, were each
  run again in a pass of their own: in the first pass the time allowed for
  waiting on the load (below) ran out during Astro's builds and before
  Hugo's, and the builds after that started at a load of up to 7.6. The
  tables have only those later runs.
- **Sheaf's runs.** The site depends on Sheaf's Elm package as if it had been
  published, as a released Sheaf's sites do: before every build, the script
  copies the checkout's package into the `ELM_HOME` the build uses, if the
  copy there differs. A first build removes `dist/`, `.sheaf/` and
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
  minutes in all per pass. The load before each build was between 2.2 and
  4.1, with a median of 2.7; only two of Astro's builds of 4,000 files started
  above 3.

Every run:

| Files | Tool | Every run (seconds) |
| ---: | --- | --- |
| 250 | Sheaf, first build | 1.05, 1.13, 1.07, 1.08, 1.04 |
| 250 | Sheaf, clean build | 0.36, 0.37, 0.36, 0.36, 0.37 |
| 250 | Sheaf, warm | 0.29, 0.30, 0.29, 0.29, 0.29 |
| 250 | Eleventy | 0.37, 0.36, 0.36, 0.36, 0.40 |
| 250 | Astro | 0.84, 0.85, 0.85, 0.84, 0.84 |
| 250 | Hugo | 0.08, 0.08, 0.12, 0.08, 0.08 |
| 500 | Sheaf, first build | 1.14, 1.29, 1.10, 1.16, 1.18 |
| 500 | Sheaf, clean build | 0.51, 0.50, 0.49, 0.49, 0.49 |
| 500 | Sheaf, warm | 0.41, 0.42, 0.42, 0.42, 0.42 |
| 500 | Eleventy | 0.43, 0.41, 0.41, 0.41, 0.43 |
| 500 | Astro | 1.17, 1.15, 1.15, 1.13, 1.13 |
| 500 | Hugo | 0.12, 0.12, 0.12, 0.12, 0.12 |
| 1,000 | Sheaf, first build | 1.43, 1.37, 1.46, 1.44, 1.40 |
| 1,000 | Sheaf, clean build | 0.78, 0.76, 0.77, 0.76, 0.77 |
| 1,000 | Sheaf, warm | 0.71, 0.69, 0.69, 0.67, 0.68 |
| 1,000 | Eleventy | 0.54, 0.58, 0.57, 0.55, 0.56 |
| 1,000 | Astro | 1.83, 1.75, 1.80, 1.77, 1.80 |
| 1,000 | Hugo | 0.20, 0.20, 0.20, 0.20, 0.19 |
| 2,000 | Sheaf, first build | 1.97, 1.88, 1.88, 1.86, 2.05 |
| 2,000 | Sheaf, clean build | 1.25, 1.25, 1.21, 1.24, 1.21 |
| 2,000 | Sheaf, warm | 1.12, 1.13, 1.14, 1.15, 1.17 |
| 2,000 | Eleventy | 0.80, 0.82, 0.82, 0.79, 0.82 |
| 2,000 | Astro | 3.36, 3.23, 3.25, 4.70, 3.38 |
| 2,000 | Hugo | 0.35, 0.35, 0.35, 0.34, 0.34 |
| 4,000 | Sheaf, first build | 2.77, 2.79, 2.72, 2.83, 2.86 |
| 4,000 | Sheaf, clean build | 2.13, 2.12, 2.11, 2.15, 2.15 |
| 4,000 | Sheaf, warm | 2.03, 2.03, 2.05, 2.05, 2.03 |
| 4,000 | Eleventy | 1.52, 1.45, 1.51, 1.65, 1.48 |
| 4,000 | Astro | 7.39, 7.10, 7.75, 7.83, 6.91 |
| 4,000 | Hugo | 0.67, 0.71, 0.69, 0.74, 0.66 |

### Running it yourself

You need Elm 0.19.3, Bun, Node.js, Hugo on your `PATH`, and a clone of this
repository with `bun install` run in `cli/`. On a Mac with Apple Silicon, run
everything from a native shell (`arch -arm64 /bin/bash`) with arm64 builds of
Bun and Node.js, so that no tool runs under Rosetta (see
[Elm on a Mac with Apple Silicon](troubleshooting.md#elm-on-a-mac-with-apple-silicon)),
and keep the Mac awake with `caffeinate -i`. Clone the harness, raise the
versions as this diff does, and install Eleventy and Astro:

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

Sheaf's script creates its site in `sheaf/site` the first time it runs. The
site depends on the Elm package as if it had been published: before every
build, the script copies the clone's package into `sheaf/elm-home`, which the
build uses as `ELM_HOME`, if the copy there differs. It prints which `elm` ran
and as which architecture.
Each script prints the `time` of its build and the version of its tool.

To make every run of this page in one pass, run from the harness's folder:

```sh
caffeinate -i path/to/elm-sheaf/cli/scripts/bench/run-comparison.sh results
```

Then make the page's tables from `cli/` in this repository:

```sh
bun scripts/bench/compare-table.ts path/to/bench-framework-markdown/results/results.tsv
```

The runner appends each build's time and the load average to
`results/results.tsv`, and each build's output to `results/raw/`; a build that
fails or prints no time gets no line. Both are in
[`cli/scripts/bench/`](https://github.com/IanRamosC/elm-sheaf/tree/main/cli/scripts/bench).
