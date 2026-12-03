---
title: CLI reference
section: Reference
order: 2
description: Every sheaf command and option, and every diagnostic Sheaf can report.
---

```
Usage: sheaf <command> [options]

Commands:
  sheaf build [--drafts] [--site-url <url>] [--timings]   Render the site into dist/
  sheaf check [--drafts] [--site-url <url>] [--timings]   Run every build stage without writing dist/
  sheaf dev [--port <n>]                                  Serve the site with drafts, rebuilding on every change
  sheaf init <folder> [--local <path>]                    Create a site in an empty or new folder

Options:
  --drafts          Include drafts and documents dated in the future
  --site-url <url>  Use this siteUrl instead of the one in sheaf.json
  --timings         Show how long each build step took
  --port <n>        Serve on this port instead of the first free one from 4000
  --local <path>    Use a checkout of the Sheaf repository instead of the published packages
  -h, --help        Show this help
  -v, --version     Show the version
```

Inside a site made by `sheaf init`, run the commands with `bun run dev`,
`bun run build` and `bun run check`, or with `bun sheaf` when you pass an
option, or with `sheaf` if you installed the standalone binary, with Homebrew
or with Scoop. Outside a site, `bunx elm-sheaf` runs the latest published
version.

`build`, `check` and `dev` run in the site's folder, the one with `sheaf.json`.
An option belongs only to the commands whose usage line shows it: `--drafts`
given to `dev`, which always includes drafts, is a usage error.

## `sheaf build`

Builds the site into `dist/`, leaving out drafts and documents dated after the
moment the build starts.

- `--drafts` includes them.
- `--site-url <url>` builds for this address instead of `siteUrl` in
  `sheaf.json`. It's checked the same way, and a bad value is `BAD CONFIG`.
- `--timings` prints how long each step took, after the summary line. See
  [Build timings](#build-timings).

It prints `Built 7 pages in 0.8s` when it succeeds, or
`Built 7 pages and 2 redirects in 0.8s` when documents have aliases.

## `sheaf check`

Runs every stage of `sheaf build`, from reading `sheaf.json` to rendering the
pages, without writing `dist/`, and takes the same options, `--timings` among
them. It still updates the caches in `.sheaf/cache/`, so it decodes every
image `build` would.

### Build timings

`--timings` follows a successful `build` or `check` with the time of each step.
`Images and static files` includes listing the static files and fingerprinting
the stylesheets, and `check` has no `Write dist/` step. The compile step is
`Compile Elm (cached)` when the Elm compiler was skipped. Nothing is printed
when the build fails.

```text
Built 7 pages in 1.2s

Read content               18 ms
Parse Markdown             41 ms
Highlight code             96 ms
Images and static files     9 ms
Compile Elm               765 ms
Render                    122 ms
Write dist/                35 ms
Total                    1086 ms
```

## `sheaf dev`

Builds the site with drafts, serves it, and rebuilds it whenever something
changes, then reloads the pages open in the browser. It runs until you stop it
with Ctrl-C.

- It serves at `http://127.0.0.1:<port>`, under the site's base path, and
  prints the address. Without `--port` it uses 4000, or the first free port up
  to 4010. `--port <n>` uses exactly that port, and `dev` exits with code 2 if
  it's taken.
- It watches `sheaf.json`, `elm.json`, `content/`, `static/` and the
  `source-directories` of `elm.json`.
- While the latest build has failed, pages show its diagnostics instead, and
  the browser reloads into the site once you fix them.
- It builds into `.sheaf/dev/`, never into `dist/`, and doesn't compile Elm
  with `--optimize`, so `Debug.log` works. Elm's log lines are printed as they
  happen.
- The live reload is a small script `dev` adds to each page as it serves it.
  The built files don't contain it.
- Each open tab holds one live-reload connection. Browsers allow six
  connections per origin over HTTP/1.1, so with more than six tabs open on the
  site, the extra ones stop loading until you close some.
- The base path is read once, when `dev` starts. If you change `siteUrl`'s
  path, `dev` asks you to restart it.

## `sheaf init <folder>`

Creates a site from the starter: a blog with a default theme and a GitHub Pages
workflow. It creates the folder if it's missing, and refuses one with anything
in it, hidden files included, before writing anything. Then it prints the next
steps.

- Without `--local`, the site depends on the published packages: `elm.json`
  on `ianramosc/elm-sheaf`, which Elm downloads from the package website, and
  `package.json` on `elm-sheaf` from npm.
- `--local <path>` makes the site use a clone of this repository instead of the
  published packages: `elm.json` adds the clone's `src` to its
  `source-directories`, and `package.json` depends on the clone's `cli` folder.
  It's for working on Sheaf itself.

## The `.sheaf/` folder

`build`, `check` and `dev` keep what they generate and cache in `.sheaf/` in
the site's folder: the Elm modules made from the content in `.sheaf/gen/`, the
compiled site, encoded images and highlighted code. A rebuild skips the Elm
compiler when no Elm file, `elm.json` or generated module has changed since
the last successful compile. Editing a document compiles nothing; adding,
removing or renaming one changes the generated modules, so that build
compiles once. Elm packages are taken to be what their version in `elm.json`
says, so a package edited by hand in Elm's own cache (`ELM_HOME`) isn't
noticed.

`sheaf dev` compiles Elm without the optimizations that `build` and `check`
ask for, so the cache keeps one compiled site for each, and switching between
`sheaf dev` and `sheaf build` doesn't compile again. The Elm version
is remembered in `.sheaf/cache/elm-version.json`, so a build that skips the
compiler doesn't run `elm --version` either, unless `elm` is a version
manager's script or shim, which is asked every time. Nothing in `.sheaf/`
needs keeping: delete it for a fresh build, which writes the same site.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success, including a build that printed only warnings. Also `--help` and `--version`. |
| 1 | `build` or `check` found errors in the site, or `init` refused the folder or the `--local` path. |
| 2 | The command line is wrong (an unknown command or option, or an option the command doesn't take), Bun is older than 1.4.5, or the port `dev` needs is taken. A usage error names the mistake, with a suggestion when one fits, and points to `sheaf --help`; running `sheaf` with no arguments prints the whole help. |

`sheaf dev` keeps running when a build fails, and exits with 0 when you stop
it.

## Diagnostics

Every problem is printed with a title, the file and position it comes from
when there is one, the source line underlined, and usually a hint:

```
-- UNKNOWN FIELD ---------------------------------- content/posts/welcome.md:4:1

This document has a `sumary` field, but its collection does not declare one.

    4| sumary: What's here, and what to change first.
       ^^^^^^

Did you mean `summary`?
```

A build runs in stages: reading `sheaf.json`, reading the content, parsing the
Markdown and checking its links, highlighting code and processing images,
compiling Elm, rendering the pages, and writing them. A problem in
`sheaf.json`, `elm.json` or the content's frontmatter stops the build there,
since the later stages can't trust what they would get. From the Markdown on,
every stage runs and the build reports all their problems together, then
writes nothing. A failed compile skips rendering, since there is nothing to
run. A page Elm can't make, such as one with an `UNKNOWN FIELD`, skips the
`BROKEN LINK` and `MISSING FRAGMENT` checks of local links for that build, so
a broken link may only be reported once that error is fixed. All of them are
errors except `CACHE NOT SAVED` and `BAD STYLESHEET`, which are warnings, and
`BROKEN LINK` for a stylesheet's target, a warning too.

Elm compile errors are shown as the Elm compiler writes them, with its own
titles.

### Setting up

| Title | What it means |
|---|---|
| `NO SHEAF.JSON` | There is no `sheaf.json` in the folder the command runs in. |
| `BAD CONFIG` | `sheaf.json` or `--site-url` has a problem: invalid JSON, an unknown key, a missing or invalid `siteUrl`, an unknown timezone, an unknown or left-out Shiki theme, a grammar or theme file that is missing or isn't one, or bad image settings. |
| `FOLDER NOT EMPTY` | `sheaf init` was given a folder with something in it, or a file. |
| `NOT A SHEAF REPOSITORY` | The `--local` path has no `src/Sheaf.elm` and `cli/package.json`. |
| `ELM NOT FOUND` | There is no `elm` in the site's `node_modules/.bin` or on the `PATH`. |
| `WRONG ELM VERSION` | The `elm` Sheaf found isn't 0.19.3. |
| `BAD ELM JSON` | The site's `elm.json` is missing, can't be read, or isn't a valid JSON object, or the version of `ianramosc/elm-sheaf` isn't a string. |
| `UNSUPPORTED SHEAF VERSION` | `elm.json` depends on a version of `ianramosc/elm-sheaf` outside `1.0.0 <= v < 2.0.0`, or one that isn't `MAJOR.MINOR.PATCH`; or the Elm package and the CLI speak different versions of the protocol, and the message says which to upgrade. |
| `SHEAF PACKAGE MISSING` | `elm.json` has no `ianramosc/elm-sheaf` dependency, and none of its `source-directories` holds `Sheaf.elm`. |
| `SHEAF PACKAGE TWICE` | `elm.json` has the dependency and also a source directory that holds `Sheaf.elm`, as after leaving `--local`. Elm would find every Sheaf module twice. |

### Content and frontmatter

| Title | What it means |
|---|---|
| `BAD COLLECTION NAME` | A folder in `content/` isn't a valid collection name, or is a URL scheme such as `http`. |
| `MISPLACED DOCUMENT` | A Markdown file isn't `<name>.md` or `<name>/index.md` directly inside a collection folder. |
| `UNKNOWN COLLECTION` | A folder in `content/` that no route or feed uses, or a `Collection.named` with no folder. |
| `BAD FRONTMATTER` | The frontmatter isn't valid YAML of `key: value` lines, a reserved key such as `date` or `image` has an invalid value, or a field your decoder reads has the wrong type or fails its validation; or a key or value holds an unpaired surrogate such as `"\uDC00"`, which UTF-8 can't hold. |
| `UNKNOWN FIELD` | A frontmatter key the collection's decoder doesn't declare. |
| `MISSING FIELD` | A `required` field is missing. |
| `BAD SLUG` | A file or folder name can't become a URL path segment; set `slug` to fix it. |
| `BAD DATE` | The date at the start of a file name isn't a real date. |
| `BAD ALIAS` | An entry of `aliases` isn't a path on the site such as `/2019/old-name/`: it is a full URL, has a `..`, `?`, `#`, `%` or empty segment, is in `/_sheaf/` or is `/robots.txt` or `/sitemap.xml`, or isn't text. |
| `MISSING DATE` | A document of a collection listed by date or in a feed has no date. |
| `DUPLICATE DOCUMENT` | Two documents of a collection have the same slug. |
| `NAME CLASH` | Two slugs of a collection become the same Elm name, or two collection folders the same Elm module. |
| `UNUSABLE SLUG` | A slug has no ASCII letter or digit to make an Elm name from. |

### Markdown and links

| Title | What it means |
|---|---|
| `BROKEN LINK` | A link to a collection or slug that doesn't exist, or a link in Markdown or a template to a path where the build writes no page or file, or outside the site's base path. A stylesheet's `url()` or `@import` to a file that isn't in `static/` is a warning, and is left as written. |
| `MISSING FRAGMENT` | A link's `#fragment` isn't the id of any element on the page it points into. |
| `CASE MISMATCH` | A linked file or image exists, but with different capitals, which Linux treats as a different name. |
| `LOCAL FILE LINK` | A link to a file in `content/` that isn't a document, which wouldn't be published. |
| `LINK TO DRAFT` | A published page links to a draft or a future-dated document. |
| `NO PAGE FOR LINK` | A link to a document whose collection has no `Route.eachItem` route, or to a group with no `Route.groupedBy` route for its pattern. |
| `RAW HTML` | The Markdown contains HTML. |
| `BAD CODE OPTIONS` | A code fence's options after the language can't be read, or name a line the block doesn't have. |
| `UNKNOWN LANGUAGE` | A code block's language isn't one Sheaf can highlight: Shiki doesn't know it, or it's one of the GPL-3.0 grammars Sheaf leaves out. |
| `UNKNOWN COMPONENT` | A directive names a component the site doesn't declare. |
| `WRONG COMPONENT KIND` | A leaf component is used as a container, or the reverse. |
| `UNKNOWN ATTRIBUTE` | A component attribute the component doesn't declare. |
| `MISSING ATTRIBUTE` | A `required` component attribute is missing. |
| `BAD ATTRIBUTE` | A component attribute's value can't be decoded. |
| `DUPLICATE ATTRIBUTE` | An attribute is written twice; classes are the exception. |
| `DIRECTIVE LABEL` | A component has a `[label]`, which this version doesn't take. |
| `UNCLOSED COMPONENT` | A container component has no closing `:::`. |
| `BAD EXCERPT MARKER` | A second `::more`, one inside a component, list or quote, or one with attributes or a label. |
| `BAD COMPONENT NAME` | The site declares a component whose name Markdown can't use. |
| `DUPLICATE COMPONENT` | The site declares two components with the same name. |
| `RESERVED COMPONENT` | The site declares a component named `more`, which ends a document's excerpt. |

### Images and static files

| Title | What it means |
|---|---|
| `MISSING IMAGE` | No file at an image's path, or a path that isn't validly percent-encoded. |
| `IMAGE OUTSIDE FOLDER` | An image path leads out of `content/` or `static/`. |
| `UNSUPPORTED IMAGE` | An image in a format Sheaf doesn't publish, or an image URL with a scheme other than `http`, `https` or `data`. |
| `SVG WITHOUT SIZE` | An SVG has neither a `width` and `height` in pixels nor a `viewBox`. |
| `BAD IMAGE` | An image can't be decoded: it isn't an image, it's damaged, or it's too large. |
| `IMAGE NOT READABLE` | An image file can't be read. |
| `CACHE NOT WRITABLE` | `.sheaf/cache/images/` can't be written to. |
| `CACHE NOT SAVED` | A warning: the highlighted code couldn't be cached, so the next build highlights it again. |
| `BROKEN SYMLINK` | A symlink in `static/` leads to nothing. |
| `SYMLINK OUTSIDE SITE` | A symlink in `static/` leads outside the site's folder. |
| `SYMLINK LOOP` | A symlink in `static/` leads to a folder that contains it. |
| `STATIC FILE CLASH` | A file in `static/` has the path of something Sheaf writes, or is under `static/_sheaf/`, or has the name of the hashed copy of a stylesheet or of a file a stylesheet refers to. |
| `BAD STYLESHEET` | A warning: a stylesheet in `static/` imports itself through `@import`, directly or through others, so the stylesheets in that loop aren't rewritten. |

### Routes, feeds and pages

| Title | What it means |
|---|---|
| `BAD ROUTE` | A route or feed pattern can't be written: no leading `/`, a missing or misplaced `:slug` or `:group`, a path under `/_sheaf/`, or a `perPage` or `limit` below 1. |
| `DUPLICATE PAGE` | Two routes or aliases write the same file, compared without regard to case. |
| `NAME TOO LONG` | A page, feed or alias would be written with a file or folder name over 255 bytes, which most file systems refuse; a long tag is the usual cause. |
| `ALIAS WITHOUT PAGE` | A document has `aliases`, but its collection has no `Route.eachItem` route for them to redirect to. |
| `NO PAGE FOR FEED` | A feed's collection has no `Route.eachItem` route for its items to link to. |
| `UNKNOWN FEED` | `Head.rssFeed` or `Head.atomFeed` names a feed the site doesn't declare, or `Head.groupRssFeed` or `Head.groupAtomFeed` names a pattern that isn't the pattern of a `Feed.groupedBy` feed. |
| `UNKNOWN STYLESHEET` | `Head.stylesheet` links a site path that isn't a `.css` file in `static/`. |
| `UNKNOWN SCRIPT` | `Head.script` links a site path that isn't a `.js` or `.mjs` file in `static/`. |
| `BAD SCRIPT ATTRIBUTE` | `Head.script` has a `data` name that isn't lowercase letters, digits and hyphens starting with a letter, starts with `data-` or is given twice, or loads a `.mjs` module with `Defer` or `Async`. |
| `MISSING SLUG` | A group value, such as a tag, has no slug, because no document's frontmatter writes it that way. `Sheaf.groupLink`, `Sheaf.groupLinkWith`, `Head.groupRssFeed` and `Head.groupAtomFeed` report it too for a value no document has. |
| `EMPTY GROUP SLUG` | A group value has no letter or digit to make a slug from. |
| `GROUP COLLISION` | Two different group values, such as `C` and `C++`, have the same slug. |
| `LINK TO EMPTY GROUP` | A link to a group whose documents are all left out of this build, from `Sheaf.groupLink`, `Sheaf.groupLinkWith`, `Head.groupRssFeed` or `Head.groupAtomFeed`. |
| `INVALID HTML` | A template made an element or attribute with an invalid name, a `<script>` or `<style>` element, or used a site path that doesn't start with a single `/`. |

### When something breaks

These point at a bug in Sheaf or in the site's Elm code rather than at the
content. If you think it's Sheaf's, please
[open an issue](https://github.com/IanRamosC/elm-sheaf/issues) with the output.
[Troubleshooting](troubleshooting.md) covers the problems around them, such as
a missing Elm, a failed install and a stale `.sheaf/`.

| Title | What it means |
|---|---|
| `ELM COMPILER FAILED` | `elm make` failed without reporting a compile error. |
| `ELM RUNTIME ERROR` | The compiled site crashed while rendering. |
| `BAD REQUEST` | The Elm package couldn't read a request of its own protocol version, which is a bug in Sheaf. |
| `SHEAF CRASHED` | `sheaf dev` caught an unexpected error; it keeps running and builds again on the next change. |
