---
title: Roadmap
section: About
order: 4
description: What is left before Sheaf's first release, and what may come after it.
---

This page lists what is planned, not what is promised: dates aren't set, and
the order can change. What has already shipped is in
[CHANGELOG.md](https://github.com/IanRamosC/elm-sheaf/blob/main/CHANGELOG.md).
To ask for something, or to say that an item below matters to you,
[open an issue](https://github.com/IanRamosC/elm-sheaf/issues).

## Before 1.0

- **Publish the packages.** Release 1.0.0 of the npm package `elm-sheaf`, with
  its standalone binaries, and of the Elm package `ianramosc/elm-sheaf`, so
  that `bunx elm-sheaf init` works without a clone. Until then, see
  [Before the first release](getting-started.md#before-the-first-release).
- **Read the API reference on the Elm package website.** The
  [API reference](api.md) moves to package.elm-lang.org once the package is
  there.
- **Measure the build times again.** The numbers on
  [Performance](performance.md) come from one laptop, on battery and under
  some load. They are to be measured again on an idle machine on mains power,
  and on Linux.

## Later

Known gaps, in no particular order.

### Links and pages

- **Checked links to pages outside a collection.** A Markdown link can point
  at a document, such as `posts:hello-world`, and the build checks it. A page
  that no document is behind, such as a search page made with `Route.single`,
  can only be linked by its path, which isn't checked.
- **Checked links that carry attributes.** `Sheaf.link` makes a checked link,
  but can't add attributes such as `aria-current` or `rel`, so a sidebar or a
  previous and next link that needs them is written with `siteHref` and isn't
  checked.
- **Checked fragments.** A link's `#fragment` isn't checked against the
  headings of the page it points at.
- **The excerpt of the previous and next documents**, for templates that show
  it beside the link.

### Feeds

- **Linking a group's feeds without the blog preset.** A site built with
  `Sheaf.site` can write a feed for each tag with `Feed.groupedBy`, but can't
  link it from the tag's pages yet ([The blog preset](templates.md#the-blog-preset)).
- **A group feed's link to its group.** The channel link of a tag's feed
  points at the site's home page rather than the tag's page.

### Images and stylesheets

- **Responsive images from templates.** Markdown images become a `<picture>`
  with several widths; a template has no helper for writing one with the
  site's base path.
- **Files a stylesheet refers to.** Files named in a stylesheet's `@import`
  and `url()` aren't fingerprinted the way stylesheets and scripts are.

### Smaller things

- **A clear error when the CLI and the Elm package don't match.** A CLI and an
  Elm package that speak different versions of the protocol between them
  should stop with `UNSUPPORTED SHEAF VERSION`, naming the version of the Elm
  package to install.

- **Switching between `sheaf dev` and `sheaf build` without a compile.** The
  cache keeps one compiled site, so each switch compiles once.
- **Wider line numbers.** Numbered code blocks leave room for three digits.
- **Footnotes in a table of contents.** A heading inside a footnote is listed
  where the footnote is written, but rendered at the end of the page.
