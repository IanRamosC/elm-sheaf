---
title: Why Sheaf
section: Start
order: 1
description: What Sheaf gives a blog, why its templates are typed Elm, what it leaves out on purpose, and when another tool fits better.
---

Sheaf turns a folder of Markdown into a static blog or a small site. Its
templates are typed Elm functions, its output is plain HTML and CSS, and its
build stops at a misspelled field, a broken link or a missing image, pointing
at the line. This page says what that gives you, why Elm is how it's done, and
when another tool would suit you better. Each claim links to the page that
shows it.

## A build that catches mistakes

A static site usually breaks quietly: a field that's misspelled, a link to a
post that was renamed, an image that never made it into the folder. Sheaf
reports these before anything is written, with the file and the line:

```
-- UNKNOWN FIELD ---------------------------------- content/posts/welcome.md:4:1

This document has a `sumary` field, but its collection does not declare one.

    4| sumary: What's here, and what to change first.
       ^^^^^^

Did you mean `summary`?
```

- **Frontmatter.** A key the site doesn't declare is `UNKNOWN FIELD`, with a
  suggestion when it's close to one it does; a missing required field and a
  value of the wrong type fail too ([Frontmatter](content.md#frontmatter)).
- **Links between your pages.** A Markdown link such as `pages:about` or
  `../pages/about.md` is checked, and so is a link to a missing file or one
  whose case only matches on macOS ([Links between documents](content.md#links-between-documents)).
  In a template, `Sheaf.link Content.Pages.about` fails to compile if the
  page is renamed or deleted ([Paths and links](templates.md#paths-and-links)).
  Every other link within the site, in Markdown or a template, is checked
  against the files the build writes, and its `#fragment` against the ids of
  the page it points into. Links to other sites aren't checked.
- **Everything else a page refers to.** Missing images, links to drafts, code
  in a language Sheaf can't highlight and a misused component each have a
  named diagnostic. The [CLI reference](cli.md#diagnostics) lists every one,
  and a [test](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/test/docs.test.ts)
  fails if one is missing from it.
- **All at once.** Every problem of a kind is reported in one run, so ten
  broken links take one fix, and `sheaf dev` shows the same report in the
  browser until it's fixed ([When something is wrong](getting-started.md#when-something-is-wrong)).

Other tools check part of this: Zola reports
[broken internal links](https://www.getzola.org/documentation/content/linking/),
and Astro validates frontmatter against a
[schema](https://docs.astro.build/en/guides/content-collections/). In Sheaf the
templates, the frontmatter decoders and the links written in templates are one
Elm program, checked by one compiler, and the build checks your content
against it.

## Plain pages for your readers

- **No JavaScript unless you add it.** Sheaf adds no JavaScript to your pages;
  you can link your own script files ([Scripts](templates.md#scripts)). Code is
  highlighted when the site is built ([Code blocks](content.md#code-blocks)).
- **Images sized for the screen.** A local image in Markdown becomes a
  `<picture>` with WebP, several widths, and its width and height, so the page
  doesn't move while it loads ([What Sheaf writes](static-files-and-images.md#what-sheaf-writes)).
- **Feeds and the rest.** The blog preset writes RSS and Atom feeds, a feed
  per tag, a sitemap and a 404 page ([The blog preset](templates.md#the-blog-preset)),
  and old URLs can redirect to the posts that moved ([Old URLs](content.md#old-urls)).
- **Files safe to cache.** Stylesheets, scripts and resized images get names
  from their content, so a host can cache them for a long time
  ([Caching](deploying.md#caching)).
- **Nothing that needs a server.** `dist/` is plain files that any static host
  serves ([Deploying](deploying.md)).

## A starter that works, and is yours

`sheaf init` writes a blog that builds: posts, pages, a paginated index, tag
pages, an archive and feeds, from seven layouts
([The blog preset](templates.md#the-blog-preset)). The layouts are copied into
your site's own Elm modules, so there is no theme to inherit from and nothing
to override: you change the file ([What's in the site](getting-started.md#whats-in-the-site)).
Its default code themes have colours that pass WCAG AA contrast
([`highlight`](configuration.md#highlight)), and the repository's CI checks
the starter's HTML, links and accessibility, the last with axe
([CONTRIBUTING.md](https://github.com/IanRamosC/elm-sheaf/blob/main/CONTRIBUTING.md#checks-that-need-more-than-bun)).

When a blog isn't enough, you can add routes of your own and keep every check
([Routes](templates.md#routes)).

## Why the templates are typed Elm

The checks above come from writing the site in a typed language. A collection
declares what its frontmatter holds:

```elm
postFrontmatter : Frontmatter PostMeta
postFrontmatter =
    Frontmatter.succeed PostMeta
        |> Frontmatter.required "title" Frontmatter.string
        |> Frontmatter.optional "summary" Frontmatter.string
        |> Frontmatter.withDefault "tags" [] (Frontmatter.list Frontmatter.string)
```

From that, Sheaf knows every key a post may have, so it can refuse one it
doesn't know, and the compiler knows that `summary` may be missing, so a
template that forgets the case doesn't compile. A template is a function from a
document to a page; it can't insert raw HTML, and an element that isn't valid
HTML fails the build ([Pages](templates.md#pages)). Each document has a
reference in Elm, so a deleted page that a template still links to is a
compile error, not a 404.

## Do I need to know Elm?

- **To write posts: no.** A post is Markdown with YAML frontmatter
  ([Content](content.md)).
- **To change the colours and fonts: no.** They are in `static/style.css`.
- **To add a frontmatter field, a component or a kind of page: a little.** A
  few lines of Elm in `src/`, which [the Elm guide](https://guide.elm-lang.org/)
  covers, and the compiler's messages say what to change
  ([How much Elm you need to know](getting-started.md#how-much-elm-you-need-to-know)).

## Fast enough, and measured

[Performance](performance.md) has the numbers, how they were taken and how to
take them again. A 500-post blog builds in 0.63 s when nothing needs
compiling, 0.69 s clean and 1.18 s from a fresh clone, on Sheaf's own
benchmark. On a third-party harness, Hugo is faster than Sheaf at every size.
Eleventy is faster than a first Sheaf build at every size, than a clean one
from 500 files up, and than a warm one from 1,000 files up; at 500 files it and
a warm Sheaf build are level. Astro is slower than every kind of Sheaf build
at every size. Sheaf builds the whole starter in those runs, feeds and archive
included, and checks every link. Every build re-renders every page: there are
no incremental builds.

## What Sheaf doesn't do, on purpose

- **No raw HTML in Markdown.** It is `RAW HTML`; write a component instead
  ([Components](content.md#components)).
- **No inline scripts.** Sheaf adds no JavaScript to your pages; you can link
  your own script files ([Scripts](templates.md#scripts)). A `<script>`
  element in a template is `INVALID HTML` ([Pages](templates.md#pages)).
- **No server rendering, API or CMS data, or data files.** Content is
  Markdown in `content/` ([Collections](content.md#collections)), and the
  output is static files.
- **No CSS pipeline.** Stylesheets are plain files in `static/`, copied as
  they are ([Static files](static-files-and-images.md#static-files)).
- **No AVIF, and no image processing from templates.** Markdown images get
  WebP and several widths; an image a template uses is published as it is
  ([`images`](configuration.md#images), [Images in templates](static-files-and-images.md#images-in-templates)).
- **No translations.** A site has one language, set in its metadata
  ([`Site.elm`](templates.md#siteelm)).
- **No incremental builds.** Each build renders every page
  ([What a build does](performance.md#what-a-build-does)).
- **Not 1.0 yet.** The packages aren't published, and anything can change
  until 1.0.0 ([Stability](stability.md), [Roadmap](roadmap.md)).

## Choose something else when…

- **[elm-pages](https://elm-pages.com/docs/what-is-elm-pages)**, if you want
  Elm with server-rendered routes, data pulled from HTTP at build time, forms,
  or pages that become a full Elm app in the browser.
- **[Hugo](https://gohugo.io/about/introduction/)**, if you build thousands
  of pages and want faster builds than Sheaf's ([Performance](performance.md)),
  or need [multilingual sites](https://gohugo.io/content-management/multilingual/),
  [Sass](https://gohugo.io/functions/css/sass/) or
  [image processing](https://gohugo.io/content-management/image-processing/)
  in templates.
- **[Zola](https://www.getzola.org/)**, if you want a single executable with
  Sass and syntax highlighting built in, and templates in
  [Tera](https://www.getzola.org/documentation/templates/overview/).
- **[Eleventy](https://www.11ty.dev/docs/why/)**, if you want to keep
  templates in Nunjucks, Liquid, WebC or JavaScript, use
  [`_data` files](https://www.11ty.dev/docs/data-global/), or move an existing
  site across a few templates at a time.
- **[Astro](https://docs.astro.build/en/concepts/why-astro/)**, if you want
  interactive islands written in React, Svelte, Vue or another UI framework,
  server rendering, or MDX.
- **A plain [Elm](https://guide.elm-lang.org/) application**, if the site is
  an application, such as a game or an editor.

## Try it

- [Getting started](getting-started.md) creates a blog on your machine; until
  the first release, it does so from a clone of the repository.
- The site you're reading is built with Sheaf, from
  [`docs/src/Site.elm`](https://github.com/IanRamosC/elm-sheaf/blob/main/docs/src/Site.elm).
- The [Showcase](https://ianramosc.github.io/elm-sheaf/showcase/) lists sites
  built with Sheaf.
