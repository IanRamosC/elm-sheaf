---
title: Performance
order: 8
description: What Sheaf does on each build, how long builds take, and how those times compare with Eleventy, Astro and Hugo.
---

This page gives Sheaf's build times as measured, the method behind them, and
the commands to measure them again. Hugo and Eleventy build the same Markdown
faster than Sheaf does; the comparison below has the numbers.

## What a build does

Every `sheaf build` reads all the content, parses and renders every page, and
writes all of `dist/`. Nothing is rendered incrementally: changing one post
re-renders the whole site, and a build takes about as long as the one before.

What a build can skip is the Elm compiler, which is the slowest step of a
small site. Sheaf keeps the compiled site in `.sheaf/` (see
[the `.sheaf/` folder](cli.md#the-sheaf-folder)) and runs `elm make` again only
when something the compiler reads has changed: a file in the source
directories of `elm.json`, `elm.json` itself, the Elm version, or the version
of Sheaf. So a build after editing content compiles nothing, and a build after
editing a template compiles once.

In this page, a *cold* build starts without `.sheaf/`, so it compiles the
site's Elm. A *warm* build has `.sheaf/` from an earlier build, so it doesn't.

## Seeing where the time goes

`sheaf build --timings` prints how long each step took. This is a warm build
of a 500-post site, made by `cli/scripts/bench.ts` as described below:

```text
Built 663 pages in 0.7s

Read content             104 ms
Parse Markdown           199 ms
Highlight code             9 ms
Images and static files    4 ms
Compile Elm (cached)       4 ms
Render                   305 ms
Write dist/              103 ms
Total                    728 ms
```

On a cold build the compile step is `Compile Elm` instead, and takes most of
the time. [Build timings](cli.md#build-timings) explains each step.

## Sheaf's own benchmark

`cli/scripts/bench.ts` creates a starter site in a temporary folder, adds
posts with tags, a code block, a list and an excerpt, then runs a first build
(without `elm-stuff/`), a clean build (with `elm-stuff/`, without `.sheaf/`)
and five warm ones. With `--published`, the site depends on the Elm package
installed as if it had been published, as a released Sheaf's sites do, instead
of compiling the package's modules as its own. From `cli/` in a clone of this
repository:

```sh
bun scripts/bench.ts --posts 500 --runs 5
bun scripts/bench.ts --posts 4000 --runs 5
```

| Posts | Pages written | Cold build | Warm build (median of 5) |
|---:|---:|---:|---:|
| 500 | 663 | 2.64 s | 0.72 s |
| 4,000 | 5,213 | 6.11 s | 4.58 s |

At 4,000 posts the warm build spends 1.9 s rendering, 1.2 s parsing Markdown,
0.8 s writing `dist/` and 0.6 s reading content. CI runs the 500-post
benchmark on Ubuntu and prints the times, without failing on them. The times
above are from the machine and the day of the comparison below.

## Compared with Eleventy, Astro and Hugo

[bench-framework-markdown](https://github.com/zachleat/bench-framework-markdown)
is Zach Leatherman's harness for timing how fast site generators build
Markdown. It has 250, 500, 1,000, 2,000 and 4,000 sample files, each with a
title and a few paragraphs, and a script per tool that clears the tool's
output, copies the samples in and times one build. Sheaf's script is
[`cli/scripts/bench/bench-sheaf.sh`](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/scripts/bench/bench-sheaf.sh).

Each time is the median of five runs, in seconds, measured with the shell's
`time`. The versions, the machine and the date are under
[How the comparison was run](#how-the-comparison-was-run).

| Files | Sheaf, cold | Sheaf, warm | Eleventy | Astro | Hugo |
|---:|---:|---:|---:|---:|---:|
| 250 | 2.17 | 0.31 | 0.37 | 0.90 | 0.09 |
| 500 | 2.25 | 0.47 | 0.43 | 1.20 | 0.12 |
| 1,000 | 2.54 | 0.84 | 0.56 | 1.84 | 0.20 |
| 2,000 | 3.23 | 1.51 | 0.85 | 3.78 | 0.42 |
| 4,000 | 4.86 | 2.77 | 1.49 | 7.08 | 0.70 |

Where the other tools are faster:

- Hugo is faster than Sheaf at every size, cold or warm: 0.70 s for 4,000
  files, against 2.77 s for Sheaf's warm build.
- Eleventy is faster than a cold Sheaf build at every size, and faster than a
  warm one from 500 files up. At 4,000 files it takes about half the time of
  Sheaf's warm build.
- Astro is faster than a cold Sheaf build up to 1,000 files. A warm Sheaf
  build is faster than Astro at every size, and so is a cold one at 2,000 and
  4,000 files.

A cold Sheaf build takes about 2 s even for 250 files, because it compiles the
site's Elm. The other tools have no such step.

The tools don't write the same site. Sheaf builds the starter, which writes,
besides the posts, a paginated home page, an archive, an about page, RSS and
Atom feeds and a sitemap, and checks every link: 4,404 pages for 4,000 files.
The harness's Eleventy, Astro and Hugo sites write the posts with little or no
layout around them, as the harness has them.

### How the comparison was run

- **Machine.** A MacBook Pro with an Apple M3 Max (12 performance and 4
  efficiency cores) and 48 GB of memory, running macOS 14.4.1, on mains power.
- **Date.** 28 and 29 November 2026.
- **Versions.** Sheaf at commit `4294743`, run from source with Bun 1.4.5;
  Elm 0.19.3; Node.js 24.22.0, which runs Eleventy and Astro through `npx`;
  Eleventy 3.1.8; Astro 7.4.13 with `@astrojs/mdx` 8.1.6; Hugo 0.170.1, the
  release binary. Every tool ran natively on arm64, Elm and Node.js included.
- **Harness.** Commit `fbda1c1` of the harness, with its scripts unchanged.
  Only the versions of Eleventy and Astro in its `package.json` files were
  raised to the current releases; Hugo isn't pinned by the harness. Gatsby and
  Next.js, which the harness also has, weren't run.
- **Runs.** Each tool built 250 samples once untimed, to warm the disk cache,
  then five timed builds at each size, one tool after another.
- **Sheaf's runs.** A cold run removes `dist/`, `.sheaf/` and `elm-stuff/`
  before building, as the harness removes the other tools' output. A warm run
  builds once untimed, removes `dist/` and times the next build. The samples
  have only a `title`, and Sheaf's posts need a `date`, so the script adds the
  same date to each sample as it copies it. The other tools get the samples
  unchanged.
- **Caches.** The harness doesn't clear caches the other tools keep outside
  their output, such as Astro's `.astro/` folder.
- **Load.** The 1-minute load average before each build was between 4.0 and
  18.2, with a median of 6.1. It counts the builds just before, and Spotlight
  and a virus scanner reading the files they wrote.

Three runs were far slower than the others at their size: Sheaf's first cold
build of 250 files took 5.31 s, its second cold build of 4,000 files 33.47 s,
and Astro's third build of 2,000 files 15.51 s. They are kept in the results,
where one slow run out of five doesn't move the median. Every run:

| Files | Tool | Every run (seconds) |
|---:|---|---|
| 250 | Sheaf, cold | 5.31, 2.11, 2.14, 2.26, 2.17 |
| 250 | Sheaf, warm | 0.31, 0.31, 0.30, 0.35, 0.34 |
| 250 | Eleventy | 0.37, 0.37, 0.37, 0.43, 0.41 |
| 250 | Astro | 0.85, 0.86, 1.03, 1.01, 0.90 |
| 250 | Hugo | 0.09, 0.08, 0.08, 0.09, 0.09 |
| 500 | Sheaf, cold | 1.96, 2.19, 2.40, 2.25, 2.30 |
| 500 | Sheaf, warm | 0.47, 0.47, 0.47, 0.52, 0.52 |
| 500 | Eleventy | 0.43, 0.42, 0.42, 0.49, 0.46 |
| 500 | Astro | 1.23, 1.20, 1.15, 1.24, 1.20 |
| 500 | Hugo | 0.12, 0.12, 0.12, 0.12, 0.13 |
| 1,000 | Sheaf, cold | 2.36, 2.54, 2.50, 2.78, 2.63 |
| 1,000 | Sheaf, warm | 0.82, 0.84, 0.81, 0.95, 0.96 |
| 1,000 | Eleventy | 0.56, 0.55, 0.56, 0.59, 0.63 |
| 1,000 | Astro | 1.90, 1.80, 1.80, 1.88, 1.84 |
| 1,000 | Hugo | 0.21, 0.21, 0.20, 0.20, 0.20 |
| 2,000 | Sheaf, cold | 2.19, 4.02, 3.25, 3.14, 3.23 |
| 2,000 | Sheaf, warm | 1.40, 1.42, 1.51, 1.54, 1.58 |
| 2,000 | Eleventy | 0.81, 0.82, 0.85, 0.88, 0.87 |
| 2,000 | Astro | 3.54, 3.30, 15.51, 3.88, 3.78 |
| 2,000 | Hugo | 0.36, 0.42, 0.40, 0.45, 0.43 |
| 4,000 | Sheaf, cold | 4.31, 33.47, 4.25, 4.96, 4.86 |
| 4,000 | Sheaf, warm | 2.65, 2.71, 2.77, 2.79, 2.84 |
| 4,000 | Eleventy | 1.49, 1.45, 1.44, 1.52, 1.52 |
| 4,000 | Astro | 7.23, 6.82, 7.08, 6.99, 8.63 |
| 4,000 | Hugo | 0.71, 0.69, 0.70, 0.70, 0.79 |

### Running it yourself

You need Elm 0.19.3, Bun, Node.js, Hugo on your `PATH`, and a clone of this
repository with `bun install` run in `cli/`. Clone the harness, raise the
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
[`cli/scripts/bench/`](https://github.com/IanRamosC/elm-sheaf/tree/main/cli/scripts/bench)
also has the script that ran every tool at every size for this page, and one
that makes its tables from the results.
