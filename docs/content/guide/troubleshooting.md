---
title: Troubleshooting
section: Reference
order: 4
description: Fixes for the problems people meet first, from Elm on Apple Silicon to a missing Elm, a failed install, a broken link from a template, a taken port, a stale cache and Pagefind on a Mac.
---

Each heading is a symptom. Sheaf's own diagnostics, the ones with a title in
capitals, are listed in the [CLI reference](cli.md#diagnostics); this page
covers what goes wrong around them. If none of it helps,
[open an issue](https://github.com/IanRamosC/elm-sheaf/issues) with the
output.

## `ELM NOT FOUND`

Sheaf looks for `elm` in the site's `node_modules/.bin`, then on your `PATH`.
Run `bun install` in the site, which installs the `elm` npm package, or install
Elm 0.19.3 from the
[Elm releases](https://github.com/elm/compiler/releases) so that
`elm --version` works in the same terminal. `WRONG ELM VERSION` means Sheaf
found an `elm`, but not 0.19.3.

## `UNSUPPORTED SHEAF VERSION`

The CLI and the site's Elm package don't speak the same version of the
protocol between them. The message says which one is older:

- If the Elm package is older, raise the version of `ianramosc/elm-sheaf` in
  the site's `elm.json` to the newest 1.x release by editing it: `elm install`
  leaves a package `elm.json` already has at its version. A site that uses a
  clone of the repository through `source-directories` needs the clone updated
  instead.
- If the CLI is older, install a newer `elm-sheaf`, as
  [Getting started](getting-started.md) describes. With `bunx elm-sheaf`, check
  that the site's `package.json` doesn't pin an old version.

[Stability](stability.md#two-packages-two-versions) says which versions work
together.

## A `BROKEN LINK` from a template

A link written in a template has no line in your content to point to, so the
message names the route and the page it was found on instead:

```
While rendering 12 pages from the route `/posts/:slug/` (the first is
`/posts/hello/`), a link points to `/blog/archve/`, but the site has no page
or file there.
```

The route is the pattern given to `Route.eachItem`, `Route.single` or another
route in `src/Site.elm`; look in its template, and in the layout it shares,
for the path, written without the base path: here `siteHref "/archve/"`. A
link on many pages of a route usually comes from the shared layout. A link to
a file that is added after the build or served by the host, such as
Pagefind's `/pagefind/`, belongs in
[`uncheckedPaths`](configuration.md#uncheckedpaths).

## `bun install` fails on Elm's install script

The `elm` npm package downloads Elm's binary in an install script, which Bun
runs with the `node` on your `PATH`. It fails when:

- there is no `node` on your `PATH`: install Node.js, or use the Elm
  installer and leave `elm` out of the site's `package.json`;
- the download is blocked, for example by a proxy: install Elm from the
  [releases page](https://github.com/elm/compiler/releases) instead;
- an arm64 Bun meets an x64 Node.js on Apple Silicon, which fails with "I tried
  to get `elm` from @elm_binaries/darwin_x64": see
  [Elm on a Mac with Apple Silicon](#elm-on-a-mac-with-apple-silicon).

## Elm on a Mac with Apple Silicon

Elm 0.19.3 runs natively on Apple Silicon, but an Intel copy of it, or the
Intel half of a universal one, can end up running under Rosetta, where Elm
starts and compiles about twice as slowly. Every copy is native or can be:

- The installer from the [Elm releases](https://github.com/elm/compiler/releases)
  puts a universal binary in `/usr/local/bin/elm`, and `elm-0.19.3-mac-arm.gz`
  is the arm64 binary alone.
- npm's `elm` package installs the binary for the architecture of the Node.js
  that runs it: `@elm_binaries/darwin_arm64` for an arm64 Node.js, and
  `@elm_binaries/darwin_x64`, which always runs under Rosetta, for an x64 one.
- `bun install` in a site installs the binary for the architecture of Bun,
  but runs the `elm` package's install script with the `node` on your `PATH`.
  If an arm64 Bun meets an x64 Node.js, the script looks for the x64 binary
  and fails with "I tried to get `elm` from @elm_binaries/darwin_x64".

A Node.js installed from a terminal that itself runs under Rosetta is x64, a
Bun installed from one can be too, and every program such a terminal starts
that has an Intel half runs as x64, including a universal `elm`. So work from
a native terminal (`uname -m` prints `arm64`) with an arm64 Node.js and an
arm64 Bun (`node -p process.arch` and `bun -p process.arch` print `arm64`),
reinstalling them from it if needed, then run `npm install` or `bun install`
again. `file "$(which elm)"` shows which binary you have.

## A port is in use

`bun run dev` serves on 4000, or the first free port up to 4010. When all of
them are taken, it stops with exit code 2. Close the program that uses them, or
pick a port:

```sh
bun sheaf dev --port 4100
```

With `--port`, Sheaf uses exactly that port and never another, so a taken port
is an error. `bun run dev --port 4100` works too: Bun passes what follows the
script's name on to it.

## The site looks stale, or a build fails for no reason you can see

Sheaf keeps what it generates and caches in `.sheaf/`. Nothing in it needs
keeping, so delete it for a fresh build, which writes the same site:

```sh
rm -rf .sheaf
```

Delete `elm-stuff/` as well if Elm itself reports a corrupt package. The
[CLI reference](cli.md#the-sheaf-folder) says what `.sheaf/` holds.

## Pagefind says darwin-x64 isn't supported

On a Mac with Apple Silicon, `bunx pagefind` runs Pagefind's npm wrapper with
the `node` on your `PATH`. With an x64 Node.js there, the wrapper stops with:

```text
Failed to install either of [pagefind_extended, pagefind]. Most likely the platform darwin-x64 is not yet a supported architecture.
```

Run it with Bun's own runtime instead:

```sh
bun --bun x pagefind --site dist
```

Installing an arm64 Node.js also fixes it, as in
[Elm on a Mac with Apple Silicon](#elm-on-a-mac-with-apple-silicon). The
[Search](search.md) guide shows the plain command.

## When something breaks

`ELM COMPILER FAILED`, `ELM RUNTIME ERROR`, `BAD REQUEST` and `SHEAF CRASHED`
point at a bug in Sheaf or in the site's Elm code rather than at the content;
the [CLI reference](cli.md#when-something-breaks) lists them. Please open an
issue with the output.
