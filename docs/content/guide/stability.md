---
title: Stability
section: Reference
order: 5
description: How Sheaf is versioned, what counts as a breaking change, and where upgrades are announced.
---

Sheaf follows [Semantic Versioning](https://semver.org/): a breaking change
raises the major version, a new feature the minor version, and a fix the patch
version. This page says what that covers.

## Two packages, two versions

Sheaf is released as two packages, each with its own version
([RELEASING.md](https://github.com/IanRamosC/elm-sheaf/blob/main/RELEASING.md)):

- the npm package `elm-sheaf`, which is the `sheaf` command, with a standalone
  binary for each system on the GitHub release;
- the Elm package `ianramosc/elm-sheaf`, which a site's templates are written
  with. Elm itself chooses this package's version numbers from the changes to
  its API, with `elm bump`.

A CLI and an Elm package of the same major work together when the Elm package
is at least the version the CLI's changelog names. Otherwise the build stops
with `UNSUPPORTED SHEAF VERSION`, which says which one to upgrade: the Elm
package in `elm.json`, or the CLI. A site whose `elm.json` asks for another
major of the Elm package than the CLI's is `UNSUPPORTED SHEAF VERSION` too.

## What is breaking

A change to any of these comes only in a new major version:

- the public Elm API: every module, type and value the Elm package exposes
  ([API reference](api.md));
- the CLI's commands and options, and its [exit codes](cli.md#exit-codes);
- the keys of `sheaf.json` and what they mean ([Configuration](configuration.md));
- the reserved frontmatter keys and the rules for where documents live
  ([Content](content.md));
- the URLs a site's pages, feeds and redirect pages are written at, for the
  same content and routes;
- diagnostic titles, such as `BROKEN LINK`, which scripts may look for.

## What isn't

These can change in any release:

- the wording of a diagnostic's message and hint, and how it is laid out;
- details of the HTML Sheaf writes that don't change what a browser shows,
  such as attribute order or whitespace;
- the hashes in fingerprinted file names, which follow the files' contents;
- what `--timings` reports, and how long a build takes;
- the contents of `.sheaf/`, which a build can always write again;
- the JSON protocol between the CLI and the Elm package, which templates never
  see ([How Sheaf works](how-it-works.md#the-protocol)). When it changes, the
  CLI needs the matching release of the Elm package, and the changelog says
  so.

## New checks

A minor version can add a check, but only as a warning: the build still
succeeds, and `sheaf build` exits with 0 ([Exit codes](cli.md#exit-codes)). A
warning becomes an error only in a new major version, so a site that builds
today keeps building and deploying after a minor upgrade.

There is one exception. A minor version can add a check as an error when the
mistake it catches is already broken in the published site, such as a link to
a page that doesn't exist or an image that isn't there. The changelog lists
every new check, and says which ones are errors.

## Bun and Elm versions

- A minor version can raise the oldest Bun that Sheaf runs on. Upgrading Bun
  needs no change to a site, and Sheaf refuses to start on an older Bun and
  says which version it needs. The standalone binaries include their own Bun,
  so they aren't affected. The changelog says when the minimum changes.
- A change to the Elm version a site is built with comes only in a new major
  version, because it can mean changes to a site's templates and packages.

## Before 1.0

No version has been released yet, and 1.0.0 will be the first; there is no
0.x line. Until then, the repository's `main` branch carries a version ending
in `-dev`, such as `1.0.0-dev`, and anything in it can change without notice.
A site made from a clone, as in
[Before the first release](getting-started.md#before-the-first-release), gets
no promise until it moves to the released packages. The
[Roadmap](roadmap.md) lists what is left before 1.0.

## How upgrades are announced

- [CHANGELOG.md](https://github.com/IanRamosC/elm-sheaf/blob/main/CHANGELOG.md)
  summarizes the first release by topic, then lists what was added, changed and
  fixed in each version of the CLI, in the
  [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.
- Each CLI version has a
  [GitHub release](https://github.com/IanRamosC/elm-sheaf/releases) with its
  binaries and notes.
- For the Elm package, `elm diff ianramosc/elm-sheaf <old> <new>` lists every
  change to its API between two published versions.
