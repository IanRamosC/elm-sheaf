---
title: API reference
section: Reference
order: 3
description: The modules of the Elm package, what each one is for, and where to read their documentation.
---

The Elm package `ianramosc/elm-sheaf` is what a site's templates are written
with. Each of its modules has a documentation comment for every value it
exposes, in the form the Elm package website shows.

## Where to read it

The documentation of every published version is on
[package.elm-lang.org](https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/),
and the links below go to the latest one.

For what is on the repository's `main` branch and not yet released,
[elm-doc-preview](https://elm-doc-preview.netlify.app/?repo=IanRamosC/elm-sheaf&version=main)
shows the documentation the same way. It reads the `docs.json` at the root of
the repository, which `elm make --docs=docs.json` writes and Sheaf's tests keep
up to date. The comments themselves are in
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

[Sheaf]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf
[Sheaf.Blog]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Blog
[Sheaf.Collection]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Collection
[Sheaf.Frontmatter]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Frontmatter
[Sheaf.Document]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Document
[Sheaf.Route]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Route
[Sheaf.Feed]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Feed
[Sheaf.Component]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Component
[Sheaf.Head]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Head
[Sheaf.Html]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Html
[Sheaf.Html.Attributes]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Html-Attributes
[Sheaf.Svg]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Svg
[Sheaf.Svg.Attributes]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Svg-Attributes
[Sheaf.Image]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Image
[Sheaf.Date]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Date
[Sheaf.Ref]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Ref
[Sheaf.Program]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/Sheaf-Program
