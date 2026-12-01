---
title: How Sheaf works
section: About
order: 1
description: What happens between a folder of Markdown and dist/, and which part of Sheaf does each step.
---

Sheaf is two programs that work together. The host, the `sheaf` command, does
all the reading and writing of files. The site's own Elm code, compiled, turns
the content into pages. The host never renders a page, and the Elm code never
touches a file.

```
content/*.md, sheaf.json, static/
        |
        v
  host (sheaf, on Bun)
    read sheaf.json and the content: frontmatter, slugs, dates, drafts
    parse the Markdown and check the links between documents
    highlight code with Shiki, resize and encode images
    generate an Elm module per collection, compile the site's Elm
        |
        |  one JSON request
        v
  the site's Elm (Site.elm and its templates, with ianramosc/elm-sheaf)
    decode each document's frontmatter
    build the routes: which page goes at which path
    render every page and redirect page, and list the feeds' items
        |
        |  one JSON response
        v
  host
    write the pages, the RSS and Atom feeds and the sitemap, copy static/
        |
        v
      dist/
```

## The host

The host is written in TypeScript and runs on Bun. It reads `sheaf.json`
([Configuration](configuration.md)) and every document in `content/`
([Content](content.md)), parses the Markdown, and checks every link between
documents before anything is rendered. It highlights code blocks with
[Shiki](https://shiki.style/) and processes the images Markdown and
frontmatter point at ([Static files and images](static-files-and-images.md)).

It also writes an Elm module for each collection into `.sheaf/gen/`, with a
value for each document, which is how a template links to a document by name
and has the compiler check it. Then it compiles the site's Elm, or skips the
compiler when nothing it reads has changed.

## The site's Elm

The compiled Elm gets everything the host read in one request: the build's
address and mode, and each document with its frontmatter, its parsed Markdown
and its word count. It decodes each document's frontmatter with the
collection's decoder, works out every page from the routes, and renders each
one with its template. It answers with each page's path and HTML, the items of
each feed, the sitemap's entries and any diagnostics, such as an unknown
frontmatter field. The host then writes the files.

A template is a function from documents to a page. It has no way to read a
file or reach the network, so the page it returns is all it does.

## When something is wrong

Some problems stop the build where they are found, because what comes after
can't be trusted: `sheaf.json` and the highlight files it names, the Sheaf
package in `elm.json`, and the content's frontmatter, slugs and aliases. After
that every stage runs, and the build reports what all of them found together:
the Markdown and its links, code, images, `static/`, the Elm compiler and
rendering. A failed compile skips rendering, since there is nothing to run,
and a page Elm can't make, such as one with an `UNKNOWN FIELD`, skips the
check of local links for that build, as links to it would look broken, so a
`BROKEN LINK` or `MISSING FRAGMENT` may only be reported once that error is
fixed.

So that one mistake isn't reported twice, the host sends Elm what it can in
its place: a broken link as its text, a code block in an unknown language
without colours, a page without the image it couldn't find, and a document
without the raw HTML or the bad part of a component. Links into a page that
lost something that way don't have their fragments checked, as the missing
part may have held the id. Nothing is written while any error remains.

## The protocol

The request and the response are plain JSON, and their shape is versioned: the
host and the Elm package each know the version they speak. The Elm side
answers a request of another version with its own version and nothing else,
and the host reads the response's version before anything else, so a CLI and
an Elm package that disagree stop with `UNSUPPORTED SHEAF VERSION`, naming
the one to upgrade, rather than with an error about the shape of the JSON. The
types are in
[`cli/src/elm/protocol.ts`](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/src/elm/protocol.ts)
on the host's side and
[`src/Sheaf/Internal/Protocol.elm`](https://github.com/IanRamosC/elm-sheaf/blob/main/src/Sheaf/Internal/Protocol.elm)
on Elm's. The protocol isn't public: it changes when Sheaf needs it to, with a
matching release of the CLI and the Elm package, and templates never see it.

## Where the time goes

Every build does all of this for the whole site; nothing is rendered
incrementally. What a build can skip is the Elm compiler, and the cache in
`.sheaf/` keeps highlighted code and encoded images from one build to the
next. [What a build does](performance.md#what-a-build-does) on the Performance
page says what is skipped when, and `sheaf build --timings` shows how long
each step took.
