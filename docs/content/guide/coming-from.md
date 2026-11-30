---
title: Coming from Hugo, Jekyll or Eleventy
section: Start
order: 3
description: How the ideas of Hugo, Jekyll and Eleventy map onto Sheaf, and how to bring an existing blog's posts across.
---

This page is for moving an existing blog to Sheaf. It maps what Hugo, Jekyll
and Eleventy call things onto Sheaf, then works through the two problems an
imported post meets first: frontmatter keys Sheaf doesn't know, and HTML in
the Markdown. Start from a site made by `sheaf init`, as in
[Getting started](getting-started.md).

Sheaf is stricter than these three tools. They let a post carry front matter
that no template reads, and Jekyll and Eleventy render HTML written in the
Markdown; Sheaf stops the build at both. It reports every problem of a kind at
once, with its file and line, so an import is a list to work through.

## The same ideas, by other names

| Hugo, Jekyll or Eleventy | Sheaf |
|---|---|
| Front matter ([Hugo](https://gohugo.io/content-management/front-matter/), [Jekyll](https://jekyllrb.com/docs/front-matter/), [Eleventy](https://www.11ty.dev/docs/data-frontmatter/)) | YAML frontmatter, read by a [`Frontmatter` decoder](content.md#frontmatter) that declares every key |
| Shortcodes ([Hugo](https://gohugo.io/content-management/shortcodes/), [Eleventy](https://www.11ty.dev/docs/shortcodes/)) and [Jekyll includes](https://jekyllrb.com/docs/includes/) | [Components](content.md#components): `::name{…}` or `:::name{…}` in Markdown, rendered by an Elm view |
| Hugo [sections](https://gohugo.io/content-management/sections/) and `_index.md`, Jekyll [collections](https://jekyllrb.com/docs/collections/), Eleventy [collections](https://www.11ty.dev/docs/collections/) | [Collections](content.md#collections): each folder in `content/` is one |
| Hugo [`aliases`](https://gohugo.io/content-management/urls/#aliases), Jekyll's [`redirect_from`](https://github.com/jekyll/jekyll-redirect-from) plugin | [`aliases`](content.md#old-urls) |
| Permalinks ([Hugo](https://gohugo.io/configuration/permalinks/), [Jekyll](https://jekyllrb.com/docs/permalinks/), [Eleventy](https://www.11ty.dev/docs/permalinks/)) | [Route patterns](templates.md#routes), such as `/posts/:slug/` |
| Layouts and templates in [Go templates](https://gohugo.io/templates/introduction/), [Liquid](https://jekyllrb.com/docs/liquid/) or [Nunjucks](https://www.11ty.dev/docs/languages/) | Elm functions from a document to a page ([Templates](templates.md)) |

A few differences matter when you copy files across:

- **Front matter is YAML only.** Hugo also reads TOML (between `+++` lines)
  and JSON; convert those to YAML between `---` lines.
- **Six keys are Sheaf's own**: `slug`, `date`, `updated`, `draft`, `image`
  and `aliases` ([Content](content.md#frontmatter)). Hugo's `slug`, `date`,
  `draft` and `aliases` mean the same. Jekyll's `published: false` becomes
  `draft: true`, and its `redirect_from` becomes `aliases`. An alias in Sheaf
  is a path from the site's root, starting with `/`.
- **A file name's date counts.** Jekyll's
  [post names](https://jekyllrb.com/docs/posts/), such as
  `2026-11-23-hello-world.md`, work as they are: the date comes from the
  prefix and the slug is `hello-world` ([Slugs](content.md#slugs)). Hugo's
  [page bundles](https://gohugo.io/content-management/page-bundles/), a folder
  with an `index.md` and its images, are Sheaf's folder form.
- **Collections are folders, not tags.** An Eleventy post usually has
  `tags: post` to put it in the posts collection. In Sheaf the folder
  `content/posts/` does that, so drop the `post` tag, or the blog gets a tag
  page for it. Tags are still tags: the blog preset gives each one a page.
- **One folder level.** A document sits directly in its collection's folder,
  or is a folder with an `index.md` there. Deeper folders, such as Hugo's
  nested sections, are `MISPLACED DOCUMENT`. A Hugo `_index.md` holds a list
  page's text; in Sheaf that text goes in the template of the route that lists
  the collection.
- **Route patterns have `:slug` and `:group`, and nothing else.** There is no
  `:year` or `:month`. To keep date-based addresses such as
  `/2019/03/old-post/` working, list each old path under the post's `aliases`,
  and Sheaf writes a page there that sends readers on.
- **Template tags in Markdown stay text.** Jekyll processes Liquid in pages
  with front matter ([Jekyll](https://jekyllrb.com/docs/step-by-step/02-liquid/)),
  and Eleventy runs Markdown through Liquid by default
  ([Eleventy](https://www.11ty.dev/docs/languages/markdown/)), so posts can
  hold `{% include %}` or `{{ site.title }}`. Sheaf doesn't, and shows them as
  written. Search the posts for `{%` and `{{`.

## Keys Sheaf doesn't know

An imported post brings keys for the old tool: `layout`, `categories`,
`author`, `comments`. Each one is `UNKNOWN FIELD`, because the collection's
decoder doesn't declare it:

```
-- UNKNOWN FIELD ---------------------------------- content/posts/welcome.md:3:1

This document has a `layout` field, but its collection does not declare one.

    3| layout: post
       ^^^^^^

The fields declared here are `title`, `summary` and `tags`.
```

For each key, decide whether the new site uses it.

**Keep it**: declare it in `src/Site.elm`. `optional` makes it a `Maybe`, so
posts without it still decode, and `withDefault` gives a value for those that
leave it out:

```elm
type alias PostMeta =
    { title : String
    , summary : Maybe String
    , tags : List String
    , author : Maybe String
    , categories : List String
    }


postFrontmatter : Frontmatter PostMeta
postFrontmatter =
    Frontmatter.succeed PostMeta
        |> Frontmatter.required "title" Frontmatter.string
        |> Frontmatter.optional "summary" Frontmatter.string
        |> Frontmatter.withDefault "tags" [] (Frontmatter.list Frontmatter.string)
        |> Frontmatter.optional "author" Frontmatter.string
        |> Frontmatter.withDefault "categories" [] (Frontmatter.list Frontmatter.string)
```

The templates can then show `post.meta.author`, and the compiler points at any
template that still needs to handle it.

**Drop it**: delete the line from the posts. Keys such as `layout` and
`comments` only told the old tool what to do, and Sheaf decides those in Elm.
`UNKNOWN FIELD` names every file and line, so the list is the work to do.

The same choice applies to a key the old tool used under another name: rename
the key in the posts, or declare the name the posts already use.

## HTML in Markdown

Hugo leaves raw HTML out of its output unless `markup.goldmark.renderer.unsafe`
is on ([Hugo's markup settings](https://gohugo.io/configuration/markup/)).
Jekyll's default renderer, kramdown, reads
[HTML blocks](https://kramdown.gettalong.org/syntax.html#html-blocks), and
Eleventy turns on markdown-it's `html` option
([Eleventy](https://www.11ty.dev/docs/languages/markdown/)). Sheaf reports it as `RAW HTML`, since the
output holds only what your templates produce
([Content](content.md#markdown)).

Most HTML in a post is one of a few repeated things: a figure with a caption, a
video, a note box. Turn each into a component, written once in Elm and used as
a directive in every post. A video embed:

```html
<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="Video" allowfullscreen></iframe>
```

becomes a line in the post:

```markdown
::video{id=dQw4w9WgXcQ}
```

and a component in `src/Theme/Components.elm`, listed in the site's
`components`:

```elm
video : Component
video =
    Component.leaf "video"
        (Component.succeed identity
            |> Component.required "id" Component.string
        )
        (\videoId ->
            node "iframe"
                [ src ("https://www.youtube-nocookie.com/embed/" ++ videoId)
                , title "Video"
                , attribute "allowfullscreen" ""
                ]
                []
        )
```

A missing `id`, or a misspelled component name, is then an error at build
time, in every post that has it ([Components](templates.md#components)).

Some embeds bring a `<script>`, such as a comment widget or a social media
post. Sheaf adds no JavaScript to your pages; you can link your own script
files. Link the script from the layout with `Head.script`, and keep the
element it fills in the component or the template
([Scripts](templates.md#scripts) shows giscus and Plausible). For a one-off
that isn't worth a component, plain Markdown, such as a link or an image, is
often enough.

## Working through the errors

Copy the posts into `content/posts/` and the pages into `content/pages/`,
then run the check in a loop:

```sh
bun sheaf check --drafts
```

`check` runs every stage of the build without writing `dist/`, and `--drafts`
includes drafts and posts dated in the future, so they are checked too. A
build runs in stages: reading the content, parsing the Markdown and checking
its links, then compiling and rendering ([CLI reference](cli.md#diagnostics)).
Each stage reports every problem it finds before stopping, so:

1. Run `bun sheaf check --drafts`.
2. Fix every error it lists. They are usually of a few kinds at a time, such as
   all the `UNKNOWN FIELD` errors, then all the `BROKEN LINK` ones.
3. Run it again. A later stage can now report problems the earlier one hid.

Links between posts are worth converting as you go. A link to the old address,
such as `/2019/03/old-post/`, isn't checked; a link written as
`posts:old-post`, or as the file's path, is, and fails the build if the post is
renamed or removed ([Links between documents](content.md#links-between-documents)).

When `check` passes, `bun run dev` shows the site, and
[Deploying](deploying.md) covers putting it online.
