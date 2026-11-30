---
title: "Sheaf: static sites with templates in Elm"
description: A static site generator for blogs, with typed Elm templates and a build that checks the links between your pages.
---

Sheaf is for people who want a blog, or a small site of their own, that
doesn't break quietly. You write posts in Markdown; the build checks your
frontmatter, your links between pages and your images, and stops at a mistake
with the line it's on. Sheaf adds no JavaScript to your pages; you can link
your own script files.

Not sure? [Why Sheaf](guide:why) says what it gives you, and when another tool
fits better.

Sheaf isn't published yet, so until 1.0 you [create a site from a
clone](guide:getting-started#before-the-first-release):

```sh
git clone https://github.com/IanRamosC/elm-sheaf.git
cd elm-sheaf/cli
bun install
cd ../..
bun elm-sheaf/cli/src/index.ts init my-blog --local elm-sheaf
cd my-blog
bun install
bun run dev
```

Misspell a frontmatter key in a post, and the build says so:

```
-- UNKNOWN FIELD ---------------------------------- content/posts/welcome.md:4:1

This document has a `sumary` field, but its collection does not declare one.

    4| sumary: What's here, and what to change first.
       ^^^^^^

Did you mean `summary`?
```

It knows, because `src/Site.elm` declares what a post's frontmatter holds:

```elm
postFrontmatter : Frontmatter PostMeta
postFrontmatter =
    Frontmatter.succeed PostMeta
        |> Frontmatter.required "title" Frontmatter.string
        |> Frontmatter.optional "summary" Frontmatter.string
        |> Frontmatter.withDefault "tags" [] (Frontmatter.list Frontmatter.string)
```
