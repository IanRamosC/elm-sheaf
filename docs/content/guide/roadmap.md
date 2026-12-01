---
title: Roadmap
section: About
order: 4
description: What may come after Sheaf 1.0, and the gaps it knows about.
---

This page lists what is planned, not what is promised: dates aren't set, and
the order can change. What has already shipped is in
[CHANGELOG.md](https://github.com/IanRamosC/elm-sheaf/blob/main/CHANGELOG.md).
To ask for something, or to say that an item below matters to you,
[open an issue](https://github.com/IanRamosC/elm-sheaf/issues).

## Known gaps

In no particular order.

### Links and pages

- **Checked links that carry attributes.** `Sheaf.link` makes a checked link,
  but can't add attributes such as `aria-current` or `rel`, so a sidebar or a
  previous and next link that needs them is written with `siteHref`, whose
  path the build checks but the compiler doesn't.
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

- **Switching between `sheaf dev` and `sheaf build` without a compile.** The
  cache keeps one compiled site, so each switch compiles once.
- **Wider line numbers.** Numbered code blocks leave room for three digits.
- **Footnotes in a table of contents.** A heading inside a footnote is listed
  where the footnote is written, but rendered at the end of the page.
- **Build times on Linux.** The numbers on [Performance](performance.md) come
  from one Mac.
