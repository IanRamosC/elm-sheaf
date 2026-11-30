# Changelog

All notable changes to Sheaf are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the version
numbers are those of the npm package `elm-sheaf`.

## Unreleased

### Added

- `sheaf build --timings` and `sheaf check --timings` show how long each build step took.
- Code fences can mark lines (`{1,3-5}`), show inserted and deleted lines
  (`ins={4}`, `del={2}`) and number them (`showLineNumbers`).
- Templates get a document's word count and `Document.readingTime`.
- A `::more` line ends a document's excerpt, which templates get as
  `Document.excerpt`.
- The blog preset writes RSS and Atom feeds for each tag and links them from
  the tag's pages.
- `Feed.groupedBy` writes an RSS and an Atom feed for each group of a
  collection, such as each tag.
- `Head.script` links a script file from a page's head, deferred, async or as a
  module, with an optional `crossorigin` and `data-` attributes. A script in
  `static/` is linked by a copy whose name carries a hash of its contents;
  a missing one is `UNKNOWN SCRIPT`, and a bad `data-` name or a module loaded
  as a classic script is `BAD SCRIPT ATTRIBUTE`.
- `Head.stylesheet` links a copy of the stylesheet whose name carries a hash of
  its contents, so a changed theme is never served from a stale cache.
- `sheaf init` creates a site from a starter blog: a home page, a welcome post,
  an about page, a stylesheet with light and dark colour schemes, and a
  workflow that deploys to GitHub Pages. Its lists of posts show each post's
  excerpt, its posts show their reading time, and its stylesheet styles
  marked, inserted, deleted and numbered code lines.
- The npm package `elm-sheaf` provides the command `sheaf`, also available as
  `elm-sheaf`, so `bunx elm-sheaf init my-blog` works without installing Sheaf
  first.
- Standalone binaries for macOS (Apple Silicon and Intel), Linux (x64 and
  ARM64) and Windows (x64), which need no Bun, only Elm 0.19.3 on the `PATH`.
  Each release carries them with their `SHA256SUMS` and the licences of the
  code compiled into them.
- `sheaf build` renders the site into `dist/` as plain HTML and CSS, with no
  JavaScript.
- `sheaf dev` serves the site with drafts, rebuilds it on every change and
  reloads the open pages. A build error replaces the page until it is fixed.
- `sheaf check` reports every problem the build would find, without writing
  `dist/`.
- Templates are Elm functions. `Site.elm` declares the site's collections, the
  frontmatter each one holds, and the templates that render them.
- Frontmatter is decoded into Elm records. A missing or misspelled field, or a
  value of the wrong type, fails the build with the file and line.
- `Sheaf.Svg` and `Sheaf.Svg.Attributes` draw inline SVG icons in templates,
  with the names of `elm/svg`.
- Links between documents, written `pages:about` in Markdown or
  `Sheaf.link Content.Pages.about` in Elm, are checked when the site is built.
- The blog preset, `Sheaf.Blog`, makes posts, pages, a paginated index, tag
  pages, an archive, RSS and Atom feeds and a sitemap from a handful of
  layouts. Sites that don't fit it declare their own routes.
- Markdown follows CommonMark and GitHub Flavored Markdown. Directives become
  components rendered by Elm views you write.
- Code blocks are highlighted with Shiki when the site is built, in a light and
  a dark theme: `github-light-default` and `github-dark-default` unless
  `sheaf.json` says otherwise; their colours meet WCAG AA contrast. Shiki's
  GPL-3.0 grammars (`ada`, `gnuplot`, `nginx`, `org`, `racket`) and theme
  (`aurora-x`) are left out, because Sheaf's BSD-3-Clause binaries can't carry
  them.
- A site can add grammars and themes of its own, or replace Shiki's, with
  `highlight.grammars` and `highlight.themes` in `sheaf.json`.
- Local images in Markdown are resized to several widths, encoded as WebP as
  well, and written as `<picture>` elements with their dimensions. Missing
  images and paths whose case doesn't match fail the build.
- Files in `static/` are copied into the site as they are.
- Drafts, dates with a configurable time zone, and cover images.
- Every command checks that the site's `elm.json` gets the Elm package
  `ianramosc/elm-sheaf` exactly once, at a 1.x version this CLI supports.
- `Head.icon` links the site's icon, and the starter uses it for
  `static/favicon.svg`.
- Diagnostics name the file and line, suggest the closest match, and list
  every problem of a kind at once.
- `Collection.orderedBy` reads a collection in the order of a number from its
  documents' frontmatter, instead of by date.
- `Document.previous` and `Document.next` link a document to its neighbours in
  its collection, and the starter's posts end with links to the older and
  newer post.
- `Document.headings` lists a document's headings, and each heading links to
  itself with a `#`. The starter's longer posts start with a table of contents.
- `Route.eachItemIn` makes a page for each document, like `Route.eachItem`,
  and gives its template every document of the collection in order, for a
  sidebar.
- `aliases` in frontmatter keeps a document's old URLs working, with a redirect
  page at each one.
- Every build writes a `robots.txt` naming the sitemap, unless the site has its
  own.
- A page, feed or alias whose file or folder name is over 255 bytes, usually from
  a long tag, is `NAME TOO LONG`, naming the route.

### Changed

- Every `.js` and `.mjs` file in `static/` gets a copy whose name carries a
  hash of its contents, beside the original, whether a page links it or not.
  A site with no such file builds as before.
- The host and the Elm worker speak protocol version 8: the build request
  carries the scripts of `static/` with their hashed copies, and no longer
  carries the build mode, which only the host uses.
- A rebuild skips the Elm compiler when no Elm file, elm.json or generated
  module has changed.
- A build no longer runs `elm --version` when the compiler hasn't changed; a
  version manager's script is still asked every time.
- Reading Markdown is faster, most of all on large sites: checking the links
  of a 4000-post blog took about a minute and now takes milliseconds.
- Rendering pages is faster, most of all on large sites: rendering a 4000-post
  blog took about 3.5 seconds and now takes about 2.
- A site of 200 documents or more has its Markdown parsed on up to four
  cores: parsing a 4000-post blog took about 1.2 seconds and now takes
  about 0.5.
- Grouping documents by tag no longer slows down with the square of the number
  of documents that share a tag.
- Writing `dist/` is faster: each folder is made once, and a few files are
  written at a time.
- Starting the Elm compiler is faster: Sheaf asks Elm's runtime for a smaller
  allocation area, which cuts about 0.2 s from a build that compiles Elm, and
  more under Rosetta. Options in `GHCRTS` still take precedence.
- A component named `more` is now `RESERVED COMPONENT`, since a `::more` line
  ends a document's excerpt.
- Words after a code fence's language that aren't its line options, such as
  `title="app.js"`, are now `BAD CODE OPTIONS` instead of being ignored.
- A path given to `Head.stylesheet` must now be a `.css` file under `static/`,
  or it is `UNKNOWN STYLESHEET`. A query string such as `/style.css?v=2` is no
  longer needed, since the link carries a hash of the file, and is no longer
  accepted. A full URL to another site is still linked as given.

### Fixed

- Frontmatter text with an unpaired UTF-16 surrogate, which a YAML escape such
  as `"\uDC00"` writes and UTF-8 can't hold, is now `BAD FRONTMATTER` at the
  key or value. A slug or field name starting with one could hang the build.
- Text with an unpaired surrogate is now escaped in full: a `<`, `&` or quote
  just before one was written as it was. A tag, attribute or component name
  with one is rejected, a URL whose scheme has one is treated as relative, and
  a site path encodes a character just before one.
