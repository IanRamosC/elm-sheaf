---
title: Performance
section: About
order: 2
description: What Sheaf does on each build, how long builds take, and how those times compare with Eleventy, Astro and Hugo.
---

This page gives Sheaf's build times as measured, the method behind them, and
the commands to measure them again. A 500-post blog made from the starter
builds in 0.64 s when nothing needs compiling, 0.71 s clean and 1.36 s from a
fresh clone ([Sheaf's own benchmark](#sheafs-own-benchmark)). Hugo builds the
same Markdown faster than Sheaf at every size. Eleventy is faster than a first
Sheaf build at every size, than a clean one from 500 files up, and than a warm
one from 1,000 files up. The comparison below has the numbers.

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
skips the compiler doesn't start Elm at all. Each `--optimize` setting keeps
its own compiled site, so switching between `sheaf dev` and `sheaf build`
compiles once for each, and after that only when something the compiler
reads changes.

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
packages have news, which can't be skipped and is most of the 0.4 s or so a
first build took here beyond a clean one. A *clean build* keeps `elm-stuff/`
but not `.sheaf/`, so it compiles the site's Elm with Elm's own cache in place.
A *warm* build has `.sheaf/` from an earlier build, so it compiles nothing.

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
| 500 | 663 | 1.36 s | 0.71 s | 0.64 s |
| 4,000 | 5,213 | 4.27 s | 3.78 s | 3.88 s |

At 4,000 posts the warm build spends 2.0 s rendering, 0.7 s writing `dist/`,
0.6 s reading content and 0.5 s parsing Markdown. The first and clean builds
are a single run each, and at 4,000 posts the clean one came out faster than
the warm median. CI runs the 500-post benchmark on Ubuntu and prints the
times, without failing on them. The times above are from the machine and the
day of the comparison below. Each command ran once, after the comparison,
starting at a 1-minute load average of 2.79 and 2.73.

### Linux (GitHub-hosted runner)

The same two commands, run by the repository's `bench.yml` workflow on a
GitHub-hosted Ubuntu runner on 3 December 2026
([run](https://github.com/IanRamosC/elm-sheaf/actions/runs/47047611448)):

| Posts | Pages written | First build | Clean build | Warm build (median of 5) |
|---:|---:|---:|---:|---:|
| 500 | 663 | 2.37 s | 2.06 s | 1.54 s |
| 4,000 | 5,213 | 10.20 s | 9.11 s | 8.96 s |

At 4,000 posts the warm build spends 5.2 s rendering, 2.2 s parsing Markdown,
0.8 s reading content and 0.6 s writing `dist/`. A shared cloud machine's
numbers vary from one run to the next, and they aren't comparable with the
Mac's above.

## Compared with Eleventy, Astro and Hugo

[bench-framework-markdown](https://github.com/zachleat/bench-framework-markdown)
is Zach Leatherman's harness for timing how fast site generators build
Markdown. It has 250, 500, 1,000, 2,000 and 4,000 sample files, each with a
title and a few paragraphs, and a script per tool that clears the tool's
output, copies the samples in and times one build. Sheaf's script is
[`cli/scripts/bench/bench-sheaf.sh`](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/scripts/bench/bench-sheaf.sh).

Each time is the median of five runs, in seconds, measured with the shell's
`time`. Sheaf has three rows, a first, a clean and a warm build, as defined
[above](#what-a-build-does). The runs were made on 30 November 2026 on a
MacBook Pro with an Apple M3 Max and 48 GB of memory, with Sheaf run from
source and the current releases of the other tools: Eleventy 3.1.8, Astro
7.4.13 and Hugo 0.171.0. The
[benchmark README](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/scripts/bench/README.md#how-the-comparison-was-run)
has every version and how each build was run.

| Files | Sheaf, first build | Sheaf, clean build | Sheaf, warm | Eleventy | Astro | Hugo |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 250 | 0.83 | 0.38 | 0.29 | 0.40 | 0.91 | 0.09 |
| 500 | 0.95 | 0.52 | 0.43 | 0.45 | 1.20 | 0.13 |
| 1,000 | 1.24 | 0.80 | 0.72 | 0.58 | 1.83 | 0.20 |
| 2,000 | 1.68 | 1.31 | 1.22 | 0.86 | 3.33 | 0.36 |
| 4,000 | 2.61 | 2.20 | 2.10 | 1.49 | 6.62 | 0.67 |

The tools don't write the same site. Sheaf builds the starter, which writes,
besides the posts, a paginated home page, an archive, an about page, RSS and
Atom feeds and a sitemap, and checks every link: 4,404 pages for 4,000 files.
The harness's Eleventy, Astro and Hugo sites write the posts with little or no
layout around them, as the harness has them.

Where the other tools are faster:

- Hugo is faster than Sheaf at every size, in every kind of build: 0.67 s
  for 4,000 files, against 2.10 s for Sheaf's warm build.
- Eleventy is faster than a first Sheaf build at every size, than a clean one
  from 500 files up (at 250 files the clean build takes 0.38 s and Eleventy
  0.40 s), and than a warm one from 1,000 files up. A warm Sheaf build takes
  0.29 s against Eleventy's 0.40 s at 250 files, and 0.43 s against 0.45 s at
  500. At 4,000 files Eleventy takes a little under three quarters
  of the time of Sheaf's warm build.

Astro is slower than Sheaf at every size, in every kind of build; the closest
is a first Sheaf build of 250 files, at 0.83 s against Astro's 0.91 s.

A first Sheaf build takes about 0.8 s even for 250 files, most of it Elm
asking package.elm-lang.org for news of its packages, as described above. A
clean build of 250 files takes 0.38 s, of which compiling the site's Elm is
less than 0.1 s.

### Every run

| Files | Tool | Every run (seconds) |
| ---: | --- | --- |
| 250 | Sheaf, first build | 0.82, 0.81, 0.84, 0.84, 0.83 |
| 250 | Sheaf, clean build | 0.38, 0.38, 0.38, 0.38, 0.38 |
| 250 | Sheaf, warm | 0.30, 0.29, 0.30, 0.29, 0.29 |
| 250 | Eleventy | 0.39, 0.39, 0.41, 0.40, 0.40 |
| 250 | Astro | 0.91, 0.92, 0.91, 0.90, 0.90 |
| 250 | Hugo | 0.08, 0.09, 0.09, 0.08, 0.09 |
| 500 | Sheaf, first build | 0.94, 0.95, 1.01, 1.02, 0.95 |
| 500 | Sheaf, clean build | 0.53, 0.52, 0.51, 0.52, 0.52 |
| 500 | Sheaf, warm | 0.43, 0.43, 0.43, 0.43, 0.43 |
| 500 | Eleventy | 0.45, 0.45, 0.46, 0.45, 0.46 |
| 500 | Astro | 1.28, 1.22, 1.20, 1.20, 1.20 |
| 500 | Hugo | 0.12, 0.13, 0.12, 0.13, 0.13 |
| 1,000 | Sheaf, first build | 1.26, 1.24, 1.27, 1.23, 1.23 |
| 1,000 | Sheaf, clean build | 0.78, 0.80, 0.81, 0.79, 0.82 |
| 1,000 | Sheaf, warm | 0.71, 0.73, 0.72, 0.72, 0.72 |
| 1,000 | Eleventy | 0.58, 0.59, 0.58, 0.58, 0.58 |
| 1,000 | Astro | 1.98, 1.83, 1.83, 1.82, 1.83 |
| 1,000 | Hugo | 0.20, 0.19, 0.20, 0.20, 0.19 |
| 2,000 | Sheaf, first build | 1.71, 1.67, 1.68, 1.80, 1.66 |
| 2,000 | Sheaf, clean build | 1.27, 1.32, 1.33, 1.27, 1.31 |
| 2,000 | Sheaf, warm | 1.26, 1.19, 1.22, 1.20, 1.22 |
| 2,000 | Eleventy | 0.86, 0.87, 0.85, 0.87, 0.85 |
| 2,000 | Astro | 3.56, 3.33, 3.28, 3.26, 3.33 |
| 2,000 | Hugo | 0.36, 0.36, 0.35, 0.36, 0.35 |
| 4,000 | Sheaf, first build | 2.61, 2.65, 2.65, 2.59, 2.57 |
| 4,000 | Sheaf, clean build | 2.19, 2.17, 2.20, 2.20, 2.20 |
| 4,000 | Sheaf, warm | 2.10, 2.13, 2.10, 2.09, 2.10 |
| 4,000 | Eleventy | 1.50, 1.49, 1.46, 1.48, 1.49 |
| 4,000 | Astro | 7.22, 6.62, 6.59, 6.72, 6.61 |
| 4,000 | Hugo | 0.69, 0.69, 0.66, 0.67, 0.66 |

The versions, the machine, how each tool was run and the commands to run the
comparison again are in the
[benchmark README](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/scripts/bench/README.md).
