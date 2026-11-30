# Sheaf

A static site generator for blogs, with typed Elm templates and a build that checks the links between your pages.

Sheaf builds a blog, or a small site, from Markdown, and its build checks your
frontmatter, your links between pages and your images before anything ships.
Your pages are typed Elm functions, and the result is a folder of plain HTML
and CSS that any static host serves. Sheaf adds no JavaScript to your pages;
you can link your own script files.

## Quick start

Sheaf isn't published yet, so until 1.0 you
[create a site from a clone](https://ianramosc.github.io/elm-sheaf/guide/getting-started/#before-the-first-release).

Inside a site, `sheaf dev` serves it and reloads the browser on every save,
`sheaf build` renders it into `dist/`, and `sheaf check` reports problems
without writing anything.

## Documentation

[The Sheaf website](https://ianramosc.github.io/elm-sheaf/) has the guide:
[Why Sheaf](https://ianramosc.github.io/elm-sheaf/guide/why/),
[Getting started](https://ianramosc.github.io/elm-sheaf/guide/getting-started/)
and the [CLI reference](https://ianramosc.github.io/elm-sheaf/guide/cli/).
The [repository](https://github.com/IanRamosC/elm-sheaf) has the source.

## Licence

BSD-3-Clause. Sites you generate belong entirely to you.
