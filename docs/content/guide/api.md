---
title: API reference
section: Reference
order: 3
description: The modules of the Elm package, what each one is for, and where to read their documentation before the package is published.
---

The Elm package `ianramosc/elm-sheaf` is what a site's templates are written
with. Each of its modules has a documentation comment for every value it
exposes, in the form the Elm package website shows.

## Where to read it

The package isn't on [package.elm-lang.org](https://package.elm-lang.org/) yet.
A version published there can't be taken back, so the package goes there with
Sheaf's 1.0.0 release; until then, a site uses it [from a
clone](getting-started.md#before-the-first-release).

In the meantime, [elm-doc-preview](https://elm-doc-preview.netlify.app/?repo=IanRamosC/elm-sheaf&version=main)
shows the documentation of the repository's `main` branch the way the package
website will. It reads the `docs.json` at the root of the repository, which
`elm make --docs=docs.json` writes and Sheaf's tests keep up to date. The
comments themselves are in
[`src/Sheaf/`](https://github.com/IanRamosC/elm-sheaf/tree/main/src/Sheaf).

## Modules

| Module | What it's for |
| --- | --- |
| [`Sheaf`][Sheaf] | The site: its metadata, routes, feeds and components, and links between documents. |
| [`Sheaf.Blog`][Sheaf.Blog] | A blog, made from the routes and feeds any site can use. |
| [`Sheaf.Collection`][Sheaf.Collection] | A folder of Markdown documents in `content/`, and the order they're listed in. |
| [`Sheaf.Frontmatter`][Sheaf.Frontmatter] | The frontmatter fields a collection declares, and how each is read. |
| [`Sheaf.Document`][Sheaf.Document] | A document as a template receives it: its frontmatter, body, headings and neighbours. |
| [`Sheaf.Route`][Sheaf.Route] | Which pages the site has and where they're written. |
| [`Sheaf.Feed`][Sheaf.Feed] | RSS and Atom feeds of a collection, or of one of its groups. |
| [`Sheaf.Component`][Sheaf.Component] | Markdown directives rendered by views of your own. |
| [`Sheaf.Head`][Sheaf.Head] | Tags for a page's `<head>`: description, Open Graph, stylesheets, scripts and feeds. |
| [`Sheaf.Html`][Sheaf.Html] and [`Sheaf.Html.Attributes`][Sheaf.Html.Attributes] | HTML that renders to a string, with the names of `elm/html`. |
| [`Sheaf.Svg`][Sheaf.Svg] and [`Sheaf.Svg.Attributes`][Sheaf.Svg.Attributes] | Inline SVG that renders to a string, with the names of `elm/svg`. |
| [`Sheaf.Image`][Sheaf.Image] | Images Sheaf has published, such as a document's cover image. |
| [`Sheaf.Date`][Sheaf.Date] | The date of a document. |
| [`Sheaf.Ref`][Sheaf.Ref] | A reference to a document, which links and templates use instead of a URL. |
| [`Sheaf.Program`][Sheaf.Program] | The program the `sheaf` command runs. A site never uses it itself. |

The `Content.*` modules a site imports, such as `Content.Posts`, aren't part
of the package: `sheaf` generates them from `content/` on every build, as
[Content](content.md) explains.

[Sheaf]: https://elm-doc-preview.netlify.app/Sheaf?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Blog]: https://elm-doc-preview.netlify.app/Sheaf-Blog?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Collection]: https://elm-doc-preview.netlify.app/Sheaf-Collection?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Frontmatter]: https://elm-doc-preview.netlify.app/Sheaf-Frontmatter?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Document]: https://elm-doc-preview.netlify.app/Sheaf-Document?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Route]: https://elm-doc-preview.netlify.app/Sheaf-Route?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Feed]: https://elm-doc-preview.netlify.app/Sheaf-Feed?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Component]: https://elm-doc-preview.netlify.app/Sheaf-Component?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Head]: https://elm-doc-preview.netlify.app/Sheaf-Head?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Html]: https://elm-doc-preview.netlify.app/Sheaf-Html?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Html.Attributes]: https://elm-doc-preview.netlify.app/Sheaf-Html-Attributes?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Svg]: https://elm-doc-preview.netlify.app/Sheaf-Svg?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Svg.Attributes]: https://elm-doc-preview.netlify.app/Sheaf-Svg-Attributes?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Image]: https://elm-doc-preview.netlify.app/Sheaf-Image?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Date]: https://elm-doc-preview.netlify.app/Sheaf-Date?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Ref]: https://elm-doc-preview.netlify.app/Sheaf-Ref?repo=IanRamosC/elm-sheaf&version=main
[Sheaf.Program]: https://elm-doc-preview.netlify.app/Sheaf-Program?repo=IanRamosC/elm-sheaf&version=main
