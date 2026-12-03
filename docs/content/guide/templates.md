---
title: Templates
section: Guides
order: 2
description: How a site's Elm code describes its metadata, routes, feeds and components.
---

A Sheaf site is an Elm value: the site's metadata, its routes, its feeds and its
components. This page shows how the pieces fit together. The
[API reference](api.md) documents each function.

## `Site.elm`

Every site has a `src/Site.elm` that exposes `site : Sheaf.Site`. It can't be
called `main`, because Elm rejects any `main` that isn't a program; Sheaf
generates the program that runs it into `.sheaf/gen/`, along with a module per
collection.

The starter's `Site.elm` uses the blog preset:

```elm
site : Sheaf.Site
site =
    Blog.site
        { site = metadata
        , postFrontmatter = postFrontmatter
        , pageFrontmatter = pageFrontmatter
        , postsPerPage = 10
        , feedSize = Just 20
        , tags = .tags
        , feedItem = \post -> { title = post.title, summary = post.summary }
        , layouts =
            { post = Pages.post metadata
            , page = Pages.page metadata
            , index = Pages.index metadata
            , tag = Pages.tag metadata
            , tags = Pages.tags metadata
            , archive = Pages.archive metadata
            , notFound = Pages.notFound metadata
            }
        , components = [ Components.callout ]
        }


metadata : Sheaf.Metadata
metadata =
    { title = "My blog"
    , description = "Notes, written in Markdown and built with Sheaf."
    , author = { name = "Your Name", email = Nothing }
    , language = "en"
    }
```

The metadata is the site's own: the feeds use it, and `language` becomes the
`lang` of every page.

## The blog preset

`Sheaf.Blog` reads posts from `content/posts/` and pages from `content/pages/`,
each with the frontmatter decoder you give it, and declares these routes:

| Layout | Renders | At |
|---|---|---|
| `post` | one post | `/posts/<slug>/` |
| `page` | one page, such as the about page | `/<slug>/` |
| `index` | the newest posts, `postsPerPage` at a time | `/`, then `/page/2/` and on |
| `tag` | the posts with one tag, paginated the same way | `/tags/<tag>/` |
| `tags` | every tag and its posts | `/tags/` |
| `archive` | every post | `/archive/` |
| `notFound` | the page for any address with no page | `/404.html` |

It also writes an RSS feed at `/feed.xml` and an Atom feed at `/atom.xml`, with
the newest `feedSize` posts (`Nothing` keeps every post), and adds links to both
to the head of every page. `tags` says where a post's tags are, and `feedItem`
gives each post's title and summary in the feeds. Each tag has feeds of its own,
at `/tags/<tag>/feed.xml` and `/tags/<tag>/atom.xml`, which its pages link.

A page's slug can't be one of the blog's own folders, such as `archive` or
`tags`: both would be written to the same file, which is `DUPLICATE PAGE`.

You can add to the preset with `Sheaf.withRoutes`, `Sheaf.withFeeds` and
`Sheaf.withComponents`, or build a site without it (see [Routes](#routes)).
Everything the preset does, including the links from a tag's pages to that
tag's feeds, can be written with the public API ([Feeds](#feeds)).

## Pages

Every template returns a `Page`, a record of the page's title, the tags of its
`<head>`, and its body. An example site in this repository wraps every page in
the same frame:

```elm
layout : String -> List Html -> Page
layout title body =
    { title = title
    , head = [ Head.canonical, Head.rssFeed { title = "Notes", path = "/notes/feed.xml" } ]
    , body =
        [ nav []
            [ a [ siteHref "/" ] [ text "Home" ]
            , a [ siteHref "/topics/" ] [ text "Topics" ]
            , a [ siteHref "/archive/" ] [ text "Archive" ]
            ]
        , main_ [] body
        ]
    }
```

Sheaf adds `<meta charset="utf-8">` and a viewport tag before your head tags,
and writes the page as a complete HTML document.

Templates are written with `Sheaf.Html` and `Sheaf.Html.Attributes`, which
mirror `elm/html` (`div`, `a`, `class`, `href`, `text` and so on) but render to
a string. `Html` has no message type, because these pages never run Elm in the
browser. There is no way to insert raw HTML. An element or attribute name that
isn't valid HTML, or a `<script>` or `<style>` element, whose content can't be
escaped, is `INVALID HTML`. Put styles and scripts in files under `static/` and
link them from the head, with `Head.stylesheet` and
[`Head.script`](#scripts).

Inline icons are written with `Sheaf.Svg` and `Sheaf.Svg.Attributes`, which
mirror `elm/svg`. Import them qualified, since `title`, `clipPath` and `mask`
exist in more than one module:

```elm
import Sheaf.Html as Html
import Sheaf.Html.Attributes exposing (attribute)
import Sheaf.Svg as Svg
import Sheaf.Svg.Attributes as SvgA

arrow : Html.Html
arrow =
    Svg.svg
        [ SvgA.viewBox "0 0 24 24"
        , SvgA.width "24"
        , SvgA.height "24"
        , attribute "aria-hidden" "true"
        ]
        [ Svg.path [ SvgA.d "M5 12h14", SvgA.stroke "currentColor" ] [] ]
```

A template that receives a document gets a `Document meta`:

```elm
type alias Document meta =
    { ref : Ref
    , slug : String
    , date : Maybe Date
    , updated : Maybe Date
    , meta : meta
    , image : Maybe Image
    , headings : List Heading
    , wordCount : Int
    , previous : Maybe (Neighbour meta)
    , next : Maybe (Neighbour meta)
    , body : List Html
    , excerpt : Maybe (List Html)
    }

type alias Heading =
    { depth : Int, id : String, text : String }

type alias Neighbour meta =
    { ref : Ref
    , slug : String
    , date : Maybe Date
    , meta : meta
    }
```

`meta` is what your frontmatter decoder produced, `body` is the rendered
Markdown, and `image` is the cover from the `image` key (see
[Static files and images](static-files-and-images.md)). `excerpt` is the start
of the body, up to a line holding only `::more`, or `Nothing` when the document
has none (see [Excerpts](content.md#excerpts)). A list of posts can show it,
falling back to a summary:

```elm
preview : Document PostMeta -> List Html
preview document =
    case ( document.excerpt, document.meta.summary ) of
        ( Just excerpt, _ ) ->
            excerpt
                ++ [ p []
                        [ Sheaf.link document.ref
                            [ text "Read more"
                            , span [ class "visually-hidden" ] [ text (" about " ++ document.meta.title) ]
                            ]
                        ]
                   ]

        ( Nothing, Just summary ) ->
            [ p [] [ text summary ] ]

        ( Nothing, Nothing ) ->
            []
```

`headings` lists every heading of the body in order, for a table of contents.
`depth` is 1 for `#` to 6 for `######`, `id` is the heading's `id` on the page,
and `text` is its plain text, with inline code kept and images and footnote
references left out. Headings inside components, blockquotes and lists are
listed too, so pick the depths you want. A footnote's headings come after the
body's, in the order the footnotes are rendered, and an unreferenced footnote's
headings are left out. A heading with no letters or digits, such as `## !!!`,
has an empty `id`, so leave it out too:

```elm
tableOfContents : Document PostMeta -> Html
tableOfContents document =
    document.headings
        |> List.filter (\heading -> (heading.depth == 2 || heading.depth == 3) && heading.id /= "")
        |> List.map (\heading -> li [] [ a [ href ("#" ++ heading.id) ] [ text heading.text ] ])
        |> ul []
```

A component that drops or repeats its children can leave a table-of-contents
link with no target, or with two.

`wordCount` is the number of words in the body, code included, but not its
frontmatter, URLs or image descriptions. `Document.readingTime` turns it into
minutes at 200 words a minute, rounded up and at least 1:

```elm
text (String.fromInt (Document.readingTime document) ++ " min read")
```

For another pace, divide `wordCount` by your own rate.

`previous` and `next` are the documents on either side of this one, for links
to the older and newer post:

```elm
neighbourLinks : Document PostMeta -> Html
neighbourLinks document =
    nav [ class "neighbours" ]
        [ case document.previous of
            Just older ->
                Sheaf.link older.ref [ text ("← " ++ older.meta.title) ]

            Nothing ->
                text ""
        , case document.next of
            Just newer ->
                Sheaf.link newer.ref [ text (newer.meta.title ++ " →") ]

            Nothing ->
                text ""
        ]
```

A collection is read by date, oldest first, so `previous` is the older post
and `next` the newer one. A collection ordered with `Collection.orderedBy` is
read from the lowest number to the highest (see
[Ordering by a number](#ordering-by-a-number)). The first document has no
`previous` and the last has no `next`. If a collection read by date has a
published document without a date, no document of it has neighbors (a
collection of pages usually has no dates). Drafts are neighbors only in a
build that includes them. A document has the same neighbors on its own page
and in every listing, when the routes are given the same collection.

A template given to `Route.eachItemIn` also gets every published document of
the collection, as `Neighbour` records in the order a listing would show them,
for a sidebar or a list of the other posts in a series:

```elm
sidebar : List (Neighbour GuideMeta) -> Document GuideMeta -> Html
sidebar guide current =
    nav [ class "sidebar" ]
        [ ul []
            (List.map
                (\page ->
                    if page.slug == current.slug then
                        li [ attribute "aria-current" "page" ] [ text page.meta.title ]

                    else
                        li [] [ Sheaf.link page.ref [ text page.meta.title ] ]
                )
                guide
            )
        ]
```

### Paths and links

A site can be served under a path, such as `https://example.com/blog/` (see
[Configuration](configuration.md)). Link to the site's own pages and files with
`siteHref` and `siteSrc`, which add that base path:

```elm
li [] [ a [ siteHref "/archive/" ] [ text "Archive" ] ]
```

Their path must start with a single `/`, or the page is `INVALID HTML`. Plain `href` and `src` are left as
written, for links to other sites.

Link to a document with `Sheaf.link` and the reference Sheaf generates for it.
`content/pages/about.md` becomes `Content.Pages.about`, so this line from the
starter's `Theme/Layout.elm` fails to compile if the about page is renamed or
deleted:

```elm
li [] [ Sheaf.link Content.Pages.about [ text "About" ] ]
```

Every document has a reference, drafts included, so `sheaf dev` and
`sheaf build` compile the same code. Linking to a draft from a published page
is reported when the page is rendered, as `LINK TO DRAFT`.

A link that needs attributes, such as `aria-current` on the entry of the page
being shown, is `Sheaf.linkWith`. It is checked like `Sheaf.link`; an `href`
among its attributes is ignored, because the target is the reference:

```elm
li []
    [ Sheaf.linkWith [ attribute "aria-current" "page" ] Content.Pages.about [ text "About" ] ]
```

`Sheaf.groupLinkWith` does the same for `Sheaf.groupLink`.

Link to a tag's page with `Blog.tagLink`, or to any group with
`Sheaf.groupLink`. Sheaf computes a slug for each value written in
frontmatter, so link with the value as some document writes it; a value no
document uses is `MISSING SLUG`, and a group whose documents are all drafts is
`LINK TO EMPTY GROUP`. The starter links to the tags of each post:

```elm
tagLinks : List String -> List Html
tagLinks names =
    List.map (\name -> span [ class "tag" ] [ Blog.tagLink name [ text name ] ]) names
```

### The head

`Sheaf.Head` makes the tags of a page's `<head>`: `description`, `canonical`,
`stylesheet`, `script`, `icon`, `rssFeed`, `atomFeed`, `groupRssFeed`,
`groupAtomFeed`, `meta`, and Open Graph and Twitter tags for link previews. The
starter's layout starts every page with:

```elm
Head.canonical
    :: Head.description page.description
    :: Head.stylesheet "/style.css"
    :: Head.icon { path = "/favicon.svg", mediaType = "image/svg+xml" }
    :: page.head
```

and its post template adds an Open Graph preview:

```elm
Head.openGraph
    { title = document.meta.title
    , description = document.meta.summary
    , image = Maybe.map Image.src document.image
    , kind =
        case document.date of
            Just date ->
                Head.Article { published = date, modified = document.updated }

            Nothing ->
                Head.Website
    }
```

Paths given to the head are site paths, starting with `/`, and the base path
and the site's address are added for you; a path that is neither a site path
nor an `http` or `https` URL is `INVALID HTML`. `rssFeed` and `atomFeed` must
name a feed the site declares, or the page is `UNKNOWN FEED`.

`stylesheet` links a `.css` file from `static/` by the path it has there, but
the page gets a copy named by a hash of the file's contents, such as
`/style.3f2a9c1e.css`, so a changed stylesheet is never served from a stale
cache. The original is still written under its own name. A path that isn't a
stylesheet in `static/` is `UNKNOWN STYLESHEET`. That includes a hand-made cache
buster such as `/style.css?v=2`, which the hash makes unnecessary, and a name
written with percent escapes, such as `/my%20theme.css`: the path is looked up
as the file's name on disk and isn't decoded. A full `https://` URL is linked
as it is and never checked.

### Scripts

Sheaf adds no JavaScript to your pages; you can link your own script files.
`Head.script` links one from the head:

```elm
Head.script
    { src = "/js/menu.js"
    , loading = Head.Defer
    , crossOrigin = Nothing
    , data = []
    }
```

`loading` is `Head.Defer` (`defer`: run after the page is parsed, in order),
`Head.Async` (`async`: run as soon as it arrives) or `Head.Module`
(`type="module"`). `crossOrigin` is `Nothing`, `Just Head.Anonymous` or
`Just Head.UseCredentials`. `data` holds the script's `data-` attributes, named
without the prefix: `( "repo", "me/blog" )` renders `data-repo="me/blog"`. The
tag renders in that order, with no content:

```html
<script src="/blog/js/menu.3f2a9c1e.js" defer></script>
```

A site path follows the rules for `stylesheet`: it is a `.js` or `.mjs` file
in `static/`, linked by a copy named by a hash of its contents, and anything
else, including a query string, is `UNKNOWN SCRIPT`. The original is still
written under its own name, for a script that fetches it by that name, and
every `.js` and `.mjs` file in `static/` gets a hashed copy whether a page
links it or not. A full `https://` URL is linked as it is.

A `data` name that isn't lowercase ASCII letters, digits and hyphens starting
with a letter, that starts with `data-`, or that is given twice, is
`BAD SCRIPT ATTRIBUTE`, and so is a `.mjs` file loaded with `Defer` or `Async`:
a module fails as a classic script as soon as it imports anything.

A widget's snippet translates directly. giscus, for comments, renders into the
element with the class `giscus`, so put `div [ class "giscus" ] []` where the
comments go and link its script. Load it with `Head.Defer`, not the `async` of
giscus's snippet: from the head, an async script can run before the page
reaches that element, and giscus then puts its comments in the head.

```elm
Head.script
    { src = "https://giscus.app/client.js"
    , loading = Head.Defer
    , crossOrigin = Just Head.Anonymous
    , data =
        [ ( "repo", "me/blog" )
        , ( "repo-id", "R_xxxxxxxx" )
        , ( "category", "Comments" )
        , ( "category-id", "DIC_xxxxxxxx" )
        , ( "mapping", "pathname" )
        ]
    }
```

Plausible's snippet is a script made for your site plus a few inline lines
that set it up. Sheaf writes no inline script, so put those lines in a file,
`static/plausible-init.js`:

```js
window.plausible = window.plausible || function () { (plausible.q = plausible.q || []).push(arguments) };
plausible.init = plausible.init || function (i) { plausible.o = i || {} };
plausible.init();
```

and link it before the script Plausible gives you, both deferred, so they run
in that order:

```elm
[ Head.script { src = "/plausible-init.js", loading = Head.Defer, crossOrigin = Nothing, data = [] }
, Head.script { src = "https://plausible.io/js/pa-XXXXXXXXXXXXXXXX.js", loading = Head.Defer, crossOrigin = Nothing, data = [] }
]
```

Options such as `customProperties` go in the `plausible.init()` call; see
Plausible's [script update guide](https://plausible.io/docs/script-update-guide).

## Components

A component turns a Markdown directive into HTML with a view you write. Its
attributes are decoded into your own types with `Sheaf.Component`, which works
like `Sheaf.Frontmatter`. The starter's callout:

```elm
type CalloutKind
    = Note
    | Warning


callout : Component
callout =
    Component.container "callout"
        (Component.succeed identity
            |> Component.required "kind"
                (Component.oneOf [ ( "note", Note ), ( "warning", Warning ) ])
        )
        calloutView


calloutView : CalloutKind -> List Html -> Html
```

`Component.container` takes a view of the attributes and the rendered content
inside the directive; `Component.leaf` takes a view of the attributes alone.
Attributes are read with `required`, `optional` and `withDefault`, and values
with `string`, `int`, `oneOf`, `map` and `validate`. A site lists its
components in `components`, as above.

A component name starts with a letter, followed by letters, digits, `-` and
`_`; another name is `BAD COMPONENT NAME`, and two components with the same
name are `DUPLICATE COMPONENT`. The name `more` ends an excerpt, so a component
named `more` is `RESERVED COMPONENT`. How Markdown uses components, and what
each mistake is reported as, is in [Content](content.md#components).

## Routes

Without the preset, a site is `Sheaf.site` with your own collections and
routes.
[An example site](https://github.com/IanRamosC/elm-sheaf/blob/main/cli/test/fixtures/routes/src/Site.elm)
builds notes with topics this way:

```elm
notes : Collection NoteMeta
notes =
    Collection.named "notes"
        (Frontmatter.succeed NoteMeta
            |> Frontmatter.required "title" Frontmatter.string
            |> Frontmatter.withDefault "topics" [] (Frontmatter.list Frontmatter.string)
        )


site : Sheaf.Site
site =
    Sheaf.site
        { metadata =
            { title = "Notes"
            , description = "Notes without the blog preset."
            , author = { name = "Ada", email = Nothing }
            , language = "en"
            }
        , routes =
            [ Route.single "/" home
            , Route.eachItem "/notes/:slug/" notes note
            , Route.paginated "/notes/" { perPage = 2 } notes noteList
            , Route.groupedBy "/topics/:group/" { by = .topics, perPage = Nothing } notes topic
            , Route.allGroups "/topics/" .topics notes topics
            , Route.allItems "/archive/" notes archive
            , Route.notFound (layout "Not found" [ h1 [] [ text "Not found" ] ])
            ]
        , feeds =
            [ Feed.fromCollection { rss = "/notes/feed.xml", atom = "/notes/atom.xml", limit = Nothing }
                notes
                (\meta -> { title = meta.title, summary = Nothing })
            ]
        , components = []
        }
```

The route kinds are:

- `Route.single`: one page at a fixed path.
- `Route.eachItem`: a page per document; `:slug` in the pattern is the
  document's slug. A collection needs one of these, or `Route.eachItemIn`, for
  links to its documents.
- `Route.eachItemIn`: a page per document, like `Route.eachItem`, whose
  template also gets every document of the collection (see [Pages](#pages)).
- `Route.paginated`: the documents, newest first (or in the collection's
  order), `perPage` at a time. Page `k`
  is at `page/<k>/` under the first page. The template gets a `Listing`: the
  documents and a `Pagination` with the page number, the number of pages and
  the URLs of the previous and next pages.
- `Route.groupedBy`: a page per group, where `by` gives a document's values,
  such as its tags, and `:group` is the value's slug. With `perPage = Just n`
  each group is paginated like `Route.paginated`.
- `Route.allItems`: every document on one page.
- `Route.allGroups`: every group, with its documents, on one page.
- `Route.notFound`: the page written to `/404.html`, which most hosts serve for
  a missing address. It's left out of the sitemap.

Every page path ends in `/` and is written as `index.html` in that folder. A
pattern that can't be written, such as one without a leading `/`, or one under
`/_sheaf/`, which Sheaf keeps for its own files, is `BAD ROUTE`. Two routes
that would write the same file, compared without regard to case, are
`DUPLICATE PAGE`.

Group values are turned into slugs by Sheaf: `Elm` and `elm` share the page
`elm`, and so do `open source` and `open-source`. Two different values that
only collide because of punctuation, such as `C` and `C++`, are
`GROUP COLLISION`, and a value with no letter or digit is `EMPTY GROUP SLUG`.

Collections listed by `paginated`, `groupedBy`, `allItems`, `allGroups`,
`eachItemIn` or a feed are sorted by date, so their documents need one (see
[Content](content.md#dates-and-drafts)), unless the collection is ordered with
`Collection.orderedBy` and isn't in a feed (see
[Ordering by a number](#ordering-by-a-number)).

### Ordering by a number

A collection that isn't read by date, such as the pages of a manual, can be
ordered by a number from its frontmatter with `Collection.orderedBy`:

```elm
type alias DocMeta =
    { title : String
    , order : Int
    }


docs : Collection DocMeta
docs =
    Collection.named "docs"
        (Frontmatter.succeed DocMeta
            |> Frontmatter.required "title" Frontmatter.string
            |> Frontmatter.required "order" Frontmatter.int
        )
        |> Collection.orderedBy .order
```

with `order: 3` in each document's frontmatter. `paginated`, `groupedBy`,
`allItems`, `allGroups` and `eachItemIn` then list the documents from the
lowest number to the highest, and documents with the same number by slug. The
documents don't need a date. A document without the number fails to decode, like any other
required field; use `Frontmatter.withDefault "order" 0 Frontmatter.int` to make
it optional.

Feeds are still sorted by date, newest first, so a collection in a feed still
needs dates. Each route follows the order of the collection it's given, so a
route given the collection without `orderedBy` lists it by date.

## Feeds

`Feed.fromCollection` declares an RSS 2.0 feed and an Atom feed of a
collection, at the two paths you give, with the newest `limit` documents
(`Nothing` keeps all of them). Each item holds the document's full HTML, with
every link made absolute. The function you pass gives each item's title and
summary, and the feed is titled after the site.

`Feed.groupedBy` declares an RSS and an Atom feed for each group of a
collection, such as each tag:

```elm
Feed.groupedBy
    { rss = "/tags/:group/feed.xml", atom = "/tags/:group/atom.xml", limit = Just 20 }
    { by = .tags }
    posts
    (\meta -> { title = meta.title, summary = meta.summary })
```

`:group` is filled with the group's slug, as on the pages of a
`Route.groupedBy` route, so the feed of `Elm` is `/tags/elm/feed.xml`. Each
path needs `:group` exactly once. A group's feed lists its documents newest
first, keeps at most `limit` of them, and is titled after the site and the
group's name, as in `My Blog · Elm`, where `Elm` is the group's most common
spelling, the same name the group's page template receives. It links to the
group's page on the `Route.groupedBy` route over the same collection in the
feed's folder (the RSS file's folder first, then the Atom file's), so these
feeds link to `/tags/elm/` on a `/tags/:group/` route, or to the home page
when there is no such route.

A group's pages link its feeds with `Head.groupRssFeed` and
`Head.groupAtomFeed`, given the feed's pattern and the group's name as the
template receives it, as `Sheaf.groupLink` is given a route's pattern:

```elm
Route.groupedBy "/tags/:group/"
    { by = .tags, perPage = Nothing }
    posts
    (\tag listing ->
        { title = tag
        , head =
            [ Head.groupRssFeed { title = "Posts about " ++ tag, pattern = "/tags/:group/feed.xml" } tag
            , Head.groupAtomFeed { title = "Posts about " ++ tag, pattern = "/tags/:group/atom.xml" } tag
            ]
        , body = tagPage tag listing
        }
    )
```

Any spelling of a group finds the same feeds, as for `Sheaf.groupLink`. A
pattern that isn't the `rss` (or `atom`) pattern of a `Feed.groupedBy` feed is
`UNKNOWN FEED`, even the path of another feed, such as `/feed.xml`. A name no
document has is `MISSING SLUG`, and a group with no feed, such as one whose
documents are all drafts, is `LINK TO EMPTY GROUP`. The blog preset links each
tag's feeds this way.

A feed's items link to their documents, so the collection needs a
`Route.eachItem` or `Route.eachItemIn` route; without one, the feed is
`NO PAGE FOR FEED`. Every site also gets a `sitemap.xml` of every page except
the 404 page.
