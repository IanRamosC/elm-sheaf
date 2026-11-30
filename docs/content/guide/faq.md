---
title: Questions and answers
section: About
order: 3
description: Short answers to what people ask first about Sheaf, with links to the pages that say more.
---

## Do I need to know Elm?

Not to write. A post is a Markdown file with YAML frontmatter
([Content](content.md)), and the starter's colours and fonts are in
`static/style.css`. Adding a frontmatter field, a component or a new kind of
page takes a few lines of Elm in `src/`; [The Elm guide](https://guide.elm-lang.org/)
covers what you need, and the compiler's messages say what to change.
[How much Elm you need to know](getting-started.md#how-much-elm-you-need-to-know)
has the details.

## Can I add JavaScript?

Yes. Sheaf adds no JavaScript to your pages; you can link your own script
files. `Head.script` links a file from `static/`, or a full `https://` URL,
from a page's head, deferred, async or as a module
([Scripts](templates.md#scripts) has giscus and Plausible as examples). What
Sheaf doesn't write is inline script: put the code in a file. The
[search recipe](search.md) works that way, with Pagefind, and so does this
site's search page.

## Can I import my old posts?

Yes, with some work. Markdown and YAML frontmatter carry across, but Sheaf
stops at frontmatter keys the site doesn't declare and at HTML in the Markdown,
where Hugo, Jekyll and Eleventy are more lenient.
[Coming from Hugo, Jekyll or Eleventy](coming-from.md) maps their ideas onto
Sheaf and works through both.

## Is it ready for production?

Not yet. Sheaf hasn't had its first release: its packages aren't published,
and a site uses a clone of the repository
([Before the first release](getting-started.md#before-the-first-release)).
Until 1.0.0 anything can change. [Stability](stability.md) says what 1.0
promises, and the [Roadmap](roadmap.md) what is left before it.

This site is built with Sheaf, from
[`docs/src/Site.elm`](https://github.com/IanRamosC/elm-sheaf/blob/main/docs/src/Site.elm),
and [CI](https://github.com/IanRamosC/elm-sheaf/blob/main/.github/workflows/ci.yml)
builds it and checks its HTML, links and accessibility on every push to
`main` and every pull request. The [Showcase](https://ianramosc.github.io/elm-sheaf/showcase/)
lists the sites built with Sheaf.

## Does it need a server?

No. `sheaf build` writes plain files to `dist/`, which any static host can
serve ([Deploying](deploying.md)).

## Is it fast?

Hugo builds the same Markdown faster than Sheaf at every size measured.
Against Eleventy it depends on the number of pages and on what Sheaf can
reuse from the build before. [Performance](performance.md) has the measured
times against Eleventy, Astro and Hugo, how they were taken, and how to take
them again.

## Where do I ask a question or report a bug?

Bugs and feature requests go in
[the issues](https://github.com/IanRamosC/elm-sheaf/issues). For questions
about Elm itself, the [Elm Discourse](https://discourse.elm-lang.org/) is the
place.
