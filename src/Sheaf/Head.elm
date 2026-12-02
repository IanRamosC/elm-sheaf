module Sheaf.Head exposing
    ( Tag
    , description, canonical
    , openGraph, Kind(..), twitterCard, Card(..)
    , stylesheet, icon, rssFeed, atomFeed, groupRssFeed, groupAtomFeed
    , script, Loading(..), CrossOrigin(..)
    , meta
    )

{-| Tags for a page's `<head>`.

Every page's head starts with `<meta charset="utf-8">`, the viewport
`<meta name="viewport" content="width=device-width, initial-scale=1">` and the
page's `<title>`. The tags in its `head` follow, in order:

    { title = post.meta.title
    , head =
        [ Head.description post.meta.summary
        , Head.canonical
        , Head.stylesheet "/style.css"
        ]
    , body = post.body
    }


## Paths

A path that starts with a single `/`, such as `/style.css`, is a path from the
root of the site. It gets the site's base path in front, and the origin too
where a full URL is needed, as for `og:image`. An `http://` or `https://` URL
is used as given. Any other path, such as `style.css` or
`//cdn.example.com/style.css`, is reported when the page is built.

@docs Tag


# Search engines

@docs description, canonical


# Link previews

@docs openGraph, Kind, twitterCard, Card


# Linked files

@docs stylesheet, icon, rssFeed, atomFeed, groupRssFeed, groupAtomFeed


# Scripts

Sheaf adds no JavaScript to your pages; you can link your own script files.

@docs script, Loading, CrossOrigin


# Anything else

@docs meta

-}

import Sheaf.Date exposing (Date)
import Sheaf.Internal.Head as Internal


{-| A tag in a page's `<head>`.
-}
type alias Tag =
    Internal.Tag


{-| `<meta name="description">`, the summary search engines show.
-}
description : String -> Tag
description =
    Internal.Description


{-| `<link rel="canonical">`, the page's own absolute URL, such as
`https://example.com/blog/posts/hello/`.

On the [`Route.notFound`](Sheaf-Route#notFound) page it renders nothing,
because that page is served in place of any missing page and has no URL of its
own.

-}
canonical : Tag
canonical =
    Internal.Canonical


{-| The Open Graph tags that link previews read: `og:title`,
`og:description`, `og:image`, `og:url` (this page's absolute URL, left out on
the `Route.notFound` page, as for `canonical`) and `og:type`. An article also
gets `article:published_time` and `article:modified_time`, in UTC.

For a post whose `summary` is a `String`, given the date it was published:

    articlePreview : Date -> Document PostMeta -> Head.Tag
    articlePreview published post =
        Head.openGraph
            { title = post.meta.title
            , description = Just post.meta.summary
            , image = Just "/covers/hello.png"
            , kind = Head.Article { published = published, modified = post.updated }
            }

-}
openGraph : { title : String, description : Maybe String, image : Maybe String, kind : Kind } -> Tag
openGraph og =
    Internal.OpenGraph
        { title = og.title
        , description = og.description
        , image = og.image
        , type_ =
            case og.kind of
                Website ->
                    Internal.Website

                Article dates ->
                    Internal.Article dates
        }


{-| What a page is, for `og:type`: a page of the site, or an article with the
dates it was published and last changed.
-}
type Kind
    = Website
    | Article { published : Date, modified : Maybe Date }


{-| `<meta name="twitter:card">`, the kind of card shown for the page. The
card's title, description and image come from [`openGraph`](#openGraph).
-}
twitterCard : Card -> Tag
twitterCard card =
    Internal.TwitterCard
        (case card of
            Summary ->
                Internal.Summary

            SummaryLargeImage ->
                Internal.SummaryLargeImage
        )


{-| A small card with a thumbnail, or one with a large image above the title.
-}
type Card
    = Summary
    | SummaryLargeImage


{-| `<link rel="stylesheet">`, such as `Head.stylesheet "/style.css"` for
`static/style.css`.

The path is a `.css` file under `static/`, linked by the path it has there. The
page links a copy of the file whose name carries a hash of its contents, such as
`/style.3f2a9c1e.css`, so a changed stylesheet is never served from a stale
cache and the copy can be cached for a long time. The file itself is still
written under its own name.

A path that isn't a stylesheet in `static/`, or has a query string such as
`/style.css?v=2`, is `UNKNOWN STYLESHEET`. A full `https://` URL is linked as
it is.

-}
stylesheet : String -> Tag
stylesheet =
    Internal.Stylesheet


{-| `<link rel="icon">`, the icon browsers show for the site. Give it the file's
media type, as in
`Head.icon { path = "/favicon.svg", mediaType = "image/svg+xml" }` for
`static/favicon.svg`.
-}
icon : { path : String, mediaType : String } -> Tag
icon =
    Internal.Icon


{-| `<link rel="alternate">` to an RSS feed, so feed readers can find it.

A path on this site must be the `rss` file of one of the site's feeds, or the
build reports an `UNKNOWN FEED`. A full URL is not checked.

-}
rssFeed : { title : String, path : String } -> Tag
rssFeed =
    Internal.AlternateFeed Internal.Rss


{-| `<link rel="alternate">` to an Atom feed, so feed readers can find it.

A path on this site must be the `atom` file of one of the site's feeds, or the
build reports an `UNKNOWN FEED`. A full URL is not checked.

-}
atomFeed : { title : String, path : String } -> Tag
atomFeed =
    Internal.AlternateFeed Internal.Atom


{-| `<link rel="alternate">` to the RSS feed of a group, given the `rss`
pattern of a [`Feed.groupedBy`](Sheaf-Feed#groupedBy) feed and a value as
written in frontmatter, as a [`Route.groupedBy`](Sheaf-Route#groupedBy)
template receives it:

    Route.groupedBy "/tags/:group/"
        { by = .tags, perPage = Nothing }
        posts
        (\tag listing ->
            { title = tag
            , head =
                [ Head.groupRssFeed { title = "Posts about " ++ tag, pattern = "/tags/:group/feed.xml" } tag ]
            , body = tagPage tag listing
            }
        )

The value finds its group as in [`Sheaf.groupLink`](Sheaf#groupLink): any
spelling that finds the same group finds the same feed. A pattern that is not
the `rss` pattern of a `Feed.groupedBy` feed is `UNKNOWN FEED`, a value no
document has is `MISSING SLUG`, and a value whose group has no feed, such as a
group of drafts only, is `LINK TO EMPTY GROUP`.

-}
groupRssFeed : { title : String, pattern : String } -> String -> Tag
groupRssFeed =
    Internal.GroupFeed Internal.Rss


{-| `<link rel="alternate">` to the Atom feed of a group, given the `atom`
pattern of a [`Feed.groupedBy`](Sheaf-Feed#groupedBy) feed and a value as
written in frontmatter. It is checked as [`groupRssFeed`](#groupRssFeed) is.
-}
groupAtomFeed : { title : String, pattern : String } -> String -> Tag
groupAtomFeed =
    Internal.GroupFeed Internal.Atom


{-| `<script src>`, a script file for the page to load. It has no content:
a template cannot write a script inline, in the head or the body.

    Head.script
        { src = "/js/menu.js"
        , loading = Head.Defer
        , crossOrigin = Nothing
        , data = []
        }

renders, on a site whose base path is `/blog/`,

    <script src="/blog/js/menu.3f2a9c1e.js" defer></script>

A path from the site root is a `.js` or `.mjs` file under `static/`, and the
page links a copy of it whose name carries a hash of its contents, as for
[`stylesheet`](#stylesheet). The file itself is still written under its own
name, for a script that fetches it by that name. A path that isn't a script in
`static/`, or has a query string such as `/js/menu.js?v=2`, is
`UNKNOWN SCRIPT`. A full `https://` URL is linked as it is.

Every `.js` and `.mjs` file in `static/` gets a hashed copy, whether a page
links it or not.

`data` holds the script's data attributes, in order, named without `data-`:
`( "repo", "me/blog" )` renders `data-repo="me/blog"`. Their values are
escaped. A name that isn't lowercase ASCII letters, digits and hyphens starting
with a letter, that starts with `data-`, or that is given twice is
`BAD SCRIPT ATTRIBUTE`, and so is a `.mjs` file loaded with `Defer` or
`Async`, which fails as soon as it imports anything.


## Plausible analytics

Plausible's snippet loads a script made for your site and runs a few lines
that set it up. Sheaf writes no inline script, so put those lines in a file of
your own under `static/`, and link it first:

    -- static/plausible-init.js:
    -- window.plausible = window.plausible || function () { (plausible.q = plausible.q || []).push(arguments) };
    -- plausible.init = plausible.init || function (i) { plausible.o = i || {} };
    -- plausible.init();
    [ Head.script
        { src = "/plausible-init.js"
        , loading = Head.Defer
        , crossOrigin = Nothing
        , data = []
        }
    , Head.script
        { src = "https://plausible.io/js/pa-XXXXXXXXXXXXXXXX.js"
        , loading = Head.Defer
        , crossOrigin = Nothing
        , data = []
        }
    ]

Deferred scripts run in order, so `plausible.init` is set before the loader
runs. Copy your site's script URL from Plausible, and see Plausible's
[script update guide](https://plausible.io/docs/script-update-guide).


## giscus comments

giscus loads its comments into the element with the class `giscus`, so put
`div [ class "giscus" ] []` where the comments go. Load it with `Defer`, not the
`async` of giscus's snippet: from the head, an async script can run before the
page reaches that element, and giscus then puts its comments in the head.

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

-}
script :
    { src : String
    , loading : Loading
    , crossOrigin : Maybe CrossOrigin
    , data : List ( String, String )
    }
    -> Tag
script options =
    Internal.Script
        { src = options.src
        , loading =
            case options.loading of
                Defer ->
                    Internal.Defer

                Async ->
                    Internal.Async

                Module ->
                    Internal.Module
        , crossOrigin =
            Maybe.map
                (\crossOrigin ->
                    case crossOrigin of
                        Anonymous ->
                            Internal.Anonymous

                        UseCredentials ->
                            Internal.UseCredentials
                )
                options.crossOrigin
        , data = options.data
        }


{-| How a script loads: `Defer` runs it after the page is parsed, in the order
the scripts are given (`defer`); `Async` runs it as soon as it arrives
(`async`); `Module` loads it as a JavaScript module, deferred like `Defer`
(`type="module"`).
-}
type Loading
    = Defer
    | Async
    | Module


{-| The script's `crossorigin`: `anonymous` or `use-credentials`.
-}
type CrossOrigin
    = Anonymous
    | UseCredentials


{-| Any other `<meta name content>`, such as
`Head.meta { name = "author", content = "Ada Lovelace" }`.
-}
meta : { name : String, content : String } -> Tag
meta =
    Internal.Meta
