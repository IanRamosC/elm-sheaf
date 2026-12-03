# Changelog

All notable changes to Sheaf are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version
numbers are those of the npm package `elm-sheaf`.

## Unreleased

## [1.1.0] - 2026-12-03

### Added

- `Sheaf.linkWith` and `Sheaf.groupLinkWith`: checked links that carry
  attributes such as `aria-current` or `rel`.
- `Head.groupRssFeed` and `Head.groupAtomFeed`: a group's pages link the
  group's feeds, given the `Feed.groupedBy` pattern and the group's name, so
  a site built without the blog preset can link them too. A pattern no feed
  is grouped by, or a group with no pages, is an error, as with
  `Head.rssFeed`; only these new functions can make it.
- The hashed copy of a stylesheet refers to hashed copies of the local files
  its `url()` and `@import` name, so fonts and images can be cached as long as
  the stylesheet. A missing file is a `BROKEN LINK` warning and is left as
  written, as before, and an `@import` cycle is a `BAD STYLESHEET` warning.
- Install Sheaf with Homebrew (`brew install ianramosc/tap/sheaf`) or Scoop.
- Build times on Linux, from a GitHub-hosted runner, on the Performance page.

### Changed

- The CLI needs version 1.1.0 or later of the Elm package
  `ianramosc/elm-sheaf`, which speaks the new protocol: a site that depends on
  1.0.0 must raise it in `elm.json`, and `sheaf init` pins 1.1.0.
- The compile cache keeps one compiled site for `sheaf dev` and one for
  `sheaf build` and `sheaf check`, so switching between them no longer
  compiles Elm each time.
- The starter's links to the older and newer post carry `rel="prev"` and
  `rel="next"`.
- A group's feeds link to the group's page instead of the home page: the
  page of the `Route.groupedBy` route over the same collection in the feed's
  folder.

### Fixed

- Numbered code blocks of 1,000 lines or more line up: the starter's stylesheet
  reads the width the block asks for from `--line-number-width`. A site made
  from an earlier starter has its own copy of `style.css` and can use the
  variable in it the same way.
- A heading inside a footnote is listed in a table of contents where the
  footnote is rendered, after the body's headings, instead of where it is
  written.
- `sheaf dev` no longer misses an edit made while it starts watching or after
  `elm.json` or `sheaf.json` changes.

## [1.0.0] - 2026-12-01

The first release. Later releases list what is added, changed and fixed.

### Building

- `sheaf build` builds the site into `dist/` as plain HTML and CSS, with no
  JavaScript.
- A build reports every error it finds in one run, and writes nothing if there
  is any.
- Every local link and fragment on every written page is checked. A missing
  page is `BROKEN LINK` and a missing anchor is `MISSING FRAGMENT`.
  `uncheckedPaths` in `sheaf.json` lists paths the build doesn't write, such as
  a section served by another system.
- Links between documents, written `pages:about` in Markdown or
  `Sheaf.link Content.Pages.about` in Elm, are checked when the site is built.
- Markdown links that start with `/` get the base path. Relative and
  fragment-only Markdown links resolve against the document's own URL, so they
  work in excerpts and listings.
- `aliases` in frontmatter keeps a document's old URLs working, with a redirect
  page at each one.
- Every build writes a `robots.txt` naming the sitemap, unless the site has its
  own.
- A page, feed or alias whose file or folder name is over 255 bytes, usually
  from a long tag, is `NAME TOO LONG`, naming the route.
- Rebuilds skip the Elm compiler when no Elm file, `elm.json` or generated
  module has changed.
- Sites of 200 documents or more have their Markdown parsed on up to four
  cores. The guide's Performance page has measured build times.
- `--timings` on `sheaf build` and `sheaf check` shows how long each step took.

### Content

- Markdown follows CommonMark and GitHub Flavored Markdown. Directives become
  components rendered by Elm views you write. A component named `more` is
  `RESERVED COMPONENT`.
- Frontmatter is decoded into Elm records. A missing or misspelled field, or a
  value of the wrong type, fails the build with the file and line.
- Drafts, dates with a configurable time zone, and cover images.
- A `::more` line ends a document's excerpt, which templates get as
  `Document.excerpt`.
- Templates get a document's word count and `Document.readingTime`.
- `Document.headings` lists a document's headings, and each heading links to
  itself with a `#`.
- `Document.previous` and `Document.next` link a document to its neighbors in
  its collection.
- `Collection.orderedBy` reads a collection in the order of a number from its
  documents' frontmatter, instead of by date.
- Files in `static/` are copied into the site as they are.

### Templates

- Templates are Elm functions. `Site.elm` declares the site's collections, the
  frontmatter each one holds, and the templates that render them.
- The blog preset, `Sheaf.Blog`, makes posts, pages, a paginated index, tag
  pages, an archive, RSS and Atom feeds and a sitemap from a handful of
  layouts. Sites that don't fit it declare their own routes.
- `Route.eachItemIn` makes a page for each document and gives its template
  every document of the collection in order, for a sidebar.
- `Feed.groupedBy` writes an RSS and an Atom feed for each group of a
  collection, such as each tag. The blog preset links each tag's feeds from the
  tag's pages.
- `Head.stylesheet` links a copy of the stylesheet whose name carries a hash of
  its contents. The path must be a `.css` file under `static/`, or it is
  `UNKNOWN STYLESHEET`; a full URL to another site is linked as given.
- `Head.script` links a script file from a page's head, deferred, async or as a
  module, with an optional `crossorigin` and `data-` attributes. A missing
  script is `UNKNOWN SCRIPT`. A bad `data-` name or a module loaded as a
  classic script is `BAD SCRIPT ATTRIBUTE`.
- Every `.js` and `.mjs` file in `static/` gets a copy whose name carries a
  hash of its contents, beside the original.
- `Head.icon` links the site's icon.
- `Sheaf.Svg` and `Sheaf.Svg.Attributes` draw inline SVG icons in templates,
  with the names of `elm/svg`.

### Images and code

- Local images in Markdown are resized to several widths, encoded as WebP as
  well, and written as `<picture>` elements with their dimensions. Missing
  images and paths whose case doesn't match fail the build.
- Code blocks are highlighted with Shiki when the site is built, in a light and
  a dark theme: `github-light-default` and `github-dark-default` unless
  `sheaf.json` says otherwise. Their colors meet WCAG AA contrast.
- A site can add grammars and themes of its own, or replace Shiki's, with
  `highlight.grammars` and `highlight.themes` in `sheaf.json`.
- Shiki's GPL-3.0 grammars (`ada`, `gnuplot`, `nginx`, `org`, `racket`) and
  theme (`aurora-x`) are left out, because Sheaf's BSD-3-Clause binaries can't
  carry them.
- Code fences can mark lines (`{1,3-5}`), show inserted and deleted lines
  (`ins={4}`, `del={2}`) and number them (`showLineNumbers`).
- Words after a code fence's language that aren't line options, such as
  `title="app.js"`, are `BAD CODE OPTIONS`.

### CLI and dev server

- `sheaf init` creates a site from a starter blog: a home page, a welcome post,
  an about page, a stylesheet with light and dark color schemes, and a
  workflow that deploys to GitHub Pages.
- `sheaf dev` serves the site with drafts, rebuilds it on every change and
  reloads the open pages. A build error replaces the page until it is fixed.
- `sheaf check` reports every problem the build would find, without writing
  `dist/`.
- A usage error names the mistake in one line and suggests the closest command
  or option with "Did you mean".
- Diagnostics name the file and line, suggest the closest match, and list
  every problem of a kind at once.
- Starting the Elm compiler asks Elm's runtime for a smaller allocation area.
  Options in `GHCRTS` take precedence.

### Distribution

- This CLI works with `ianramosc/elm-sheaf` 1.0.0 or later within 1.x. Every
  command checks that the site's `elm.json` gets the package exactly once, at
  a 1.x version the CLI supports.
- A CLI and Elm package that disagree on the protocol version stop the build
  with `UNSUPPORTED SHEAF VERSION`, which names the one to upgrade.
- The npm package `elm-sheaf` provides the command `sheaf`, also available as
  `elm-sheaf`, so `bunx elm-sheaf init my-blog` works without installing Sheaf
  first.
- Standalone binaries for macOS (Apple Silicon and Intel), Linux (x64 and
  ARM64) and Windows (x64) need no Bun, only Elm 0.19.3 on the `PATH`. Each
  release carries them with their `SHA256SUMS` and the licenses of the code
  compiled into them.
