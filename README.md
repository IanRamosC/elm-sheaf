![Sheaf](https://raw.githubusercontent.com/IanRamosC/elm-sheaf/main/.github/assets/logo.svg)

# Sheaf

A static site generator for blogs, with typed Elm templates and a build that checks the links between your pages.

[![License: BSD-3-Clause](https://img.shields.io/badge/license-BSD--3--Clause-blue)][license]
[![CI](https://github.com/IanRamosC/elm-sheaf/actions/workflows/ci.yml/badge.svg?branch=main)][ci]
[![npm](https://img.shields.io/npm/v/elm-sheaf)][npm]
[![Elm package](https://img.shields.io/elm-package/v/ianramosc/elm-sheaf)][elm-package]

Sheaf builds a blog, or a small site, from Markdown, and its build checks your
frontmatter, your links between pages and your images before anything ships.
Your pages are typed Elm functions, and the result is a folder of plain HTML
and CSS that any static host serves.

```
-- UNKNOWN FIELD ---------------------------------- content/posts/welcome.md:4:1

This document has a `sumary` field, but its collection does not declare one.

    4| sumary: What's here, and what to change first.
       ^^^^^^

Did you mean `summary`?
```

## Quick start

```sh
bunx elm-sheaf init my-blog
cd my-blog
bun install
bun run dev
```

Then edit `content/posts/welcome.md`, and the page reloads. The starter looks
like this:

![The home page of the starter blog that sheaf init creates](https://raw.githubusercontent.com/IanRamosC/elm-sheaf/main/docs/static/images/home-light.png)

## What you get

- Frontmatter checked against what your site declares, with suggestions for
  misspelled keys.
- Links between documents checked, in Markdown and in templates.
- A blog preset with posts, pages, a paginated index, tags, an archive, RSS
  and Atom feeds, a sitemap and a 404 page.
- Responsive images: `<picture>`, WebP and several widths, with no shortcode.
- Code highlighted when the site is built, with light and dark themes.
- Sheaf adds no JavaScript to your pages; you can link your own script files.
- A starter whose layouts are copied into your site, yours to edit.

## A short example

A post is Markdown with frontmatter:

```markdown
---
title: Welcome to your blog
summary: What's here, and what to change first.
tags: [Sheaf]
---

:::callout{kind=note}
`bun run dev` rebuilds the site and reloads the browser whenever you save.
:::
```

`src/Site.elm` declares what the frontmatter holds, so a key it doesn't
declare fails the build:

```elm
postFrontmatter : Frontmatter PostMeta
postFrontmatter =
    Frontmatter.succeed PostMeta
        |> Frontmatter.required "title" Frontmatter.string
        |> Frontmatter.optional "summary" Frontmatter.string
        |> Frontmatter.withDefault "tags" [] (Frontmatter.list Frontmatter.string)
```

## Why Sheaf, and when to choose something else

Sheaf catches a blog's usual mistakes when it builds, gives readers plain
pages, and starts you with a blog that works. Writing posts needs no Elm.
Another tool may suit you better:

- [elm-pages][elm-pages] for Elm with server-rendered routes, forms or pages
  that run as an Elm app.
- [Hugo][hugo] for faster builds of thousands of pages, multilingual sites or
  image processing in templates.
- [Zola][zola] for a single executable with Sass and Tera templates.
- [Eleventy][eleventy] for templates in Nunjucks, Liquid, WebC or JavaScript,
  data files or a gradual migration.
- [Astro][astro] for interactive islands in React, Svelte or Vue, or MDX.
- A plain Elm application when the site is an application.

[Why Sheaf][why] makes the case in full, with a link for every claim.

## Documentation

[The Sheaf website][website] has the guide: [Getting started][getting-started],
[Deploying][deploying], the [API reference][api], [Performance][performance],
the [Stability][stability] policy and the [Roadmap][roadmap].

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md][contributing]
explains how to set up the repository and run the checks. Report security
problems privately, as [SECURITY.md][security] describes.

## License

Sites generated with Sheaf belong entirely to you. Sheaf puts no license,
attribution or branding requirements on your content or on the output it
produces.

The Elm package (the repository root) and the CLI (`cli/`) are released under
the [BSD-3-Clause license][license]. The starter that `sheaf init` copies into
your site, in `cli/templates/`, is also offered under the
[0BSD license][starter-license], so your site needn't carry any notice.

<!-- Full URLs, because this README is also shown on npm and on the Elm package website. -->

[elm-pages]: https://elm-pages.com/docs/what-is-elm-pages
[hugo]: https://gohugo.io/about/introduction/
[zola]: https://www.getzola.org/
[eleventy]: https://www.11ty.dev/docs/why/
[astro]: https://docs.astro.build/en/concepts/why-astro/
[website]: https://ianramosc.github.io/elm-sheaf/
[why]: https://ianramosc.github.io/elm-sheaf/guide/why/
[getting-started]: https://ianramosc.github.io/elm-sheaf/guide/getting-started/
[deploying]: https://ianramosc.github.io/elm-sheaf/guide/deploying/
[api]: https://ianramosc.github.io/elm-sheaf/guide/api/
[performance]: https://ianramosc.github.io/elm-sheaf/guide/performance/
[stability]: https://ianramosc.github.io/elm-sheaf/guide/stability/
[roadmap]: https://ianramosc.github.io/elm-sheaf/guide/roadmap/
[contributing]: https://github.com/IanRamosC/elm-sheaf/blob/main/CONTRIBUTING.md
[security]: https://github.com/IanRamosC/elm-sheaf/blob/main/SECURITY.md
[ci]: https://github.com/IanRamosC/elm-sheaf/actions/workflows/ci.yml
[npm]: https://www.npmjs.com/package/elm-sheaf
[elm-package]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/1.0.0/
[license]: https://github.com/IanRamosC/elm-sheaf/blob/main/LICENSE
[starter-license]: https://github.com/IanRamosC/elm-sheaf/blob/main/cli/templates/LICENSE
