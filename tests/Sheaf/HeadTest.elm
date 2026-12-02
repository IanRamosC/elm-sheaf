module Sheaf.HeadTest exposing (suite)

import Dict exposing (Dict)
import Expect
import Sheaf.Date exposing (Date)
import Sheaf.Head as Head exposing (Card(..), CrossOrigin(..), Kind(..), Loading(..), Tag)
import Sheaf.Html as Html
import Sheaf.Internal.Date as Date
import Sheaf.Internal.Head as Internal
import Sheaf.Internal.Html as InternalHtml
import Test exposing (Test, describe, test)
import Time


suite : Test
suite =
    describe "Sheaf.Head"
        [ renderingTests
        , scriptTests
        , pathTests
        , problemTests
        ]


{-| A tag as it is rendered on the page `/posts/a/` of a site at
`https://example.com/blog/`.
-}
render : Tag -> String
render tag =
    renderWith Dict.empty tag


{-| A tag as it is rendered on the same page of a site whose stylesheets, by
path, have the given hashed paths.
-}
renderWith : Dict String String -> Tag -> String
renderWith stylesheets =
    renderIn { stylesheets = stylesheets, scripts = Dict.empty }


{-| A tag as it is rendered on the same page of a site whose scripts, by path,
have the given hashed paths.
-}
renderWithScripts : Dict String String -> Tag -> String
renderWithScripts scripts =
    renderIn { stylesheets = Dict.empty, scripts = scripts }


renderIn : { stylesheets : Dict String String, scripts : Dict String String } -> Tag -> String
renderIn { stylesheets, scripts } tag =
    Internal.toHtml { origin = "https://example.com", basePath = "/blog/", stylesheets = stylesheets, scripts = scripts, url = Just "/posts/a/" } tag
        |> List.map Html.toString
        |> String.concat


{-| A script at `src` with no `crossorigin` and no data attributes.
-}
script : String -> Loading -> Tag
script src loading =
    Head.script { src = src, loading = loading, crossOrigin = Nothing, data = [] }


scriptTests : Test
scriptTests =
    describe "scripts"
        [ test "a script loads deferred, asynchronously or as a module" <|
            \_ ->
                [ render (script "https://cdn.example/a.js" Defer)
                , render (script "https://cdn.example/a.js" Async)
                , render (script "https://cdn.example/a.mjs" Module)
                ]
                    |> Expect.equal
                        [ "<script src=\"https://cdn.example/a.js\" defer></script>"
                        , "<script src=\"https://cdn.example/a.js\" async></script>"
                        , "<script src=\"https://cdn.example/a.mjs\" type=\"module\"></script>"
                        ]
        , test "crossorigin follows how it loads" <|
            \_ ->
                [ render (Head.script { src = "https://cdn.example/a.js", loading = Async, crossOrigin = Just Anonymous, data = [] })
                , render (Head.script { src = "https://cdn.example/a.js", loading = Defer, crossOrigin = Just UseCredentials, data = [] })
                ]
                    |> Expect.equal
                        [ "<script src=\"https://cdn.example/a.js\" async crossorigin=\"anonymous\"></script>"
                        , "<script src=\"https://cdn.example/a.js\" defer crossorigin=\"use-credentials\"></script>"
                        ]
        , test "data attributes come last, in the order given" <|
            \_ ->
                render
                    (Head.script
                        { src = "https://giscus.app/client.js"
                        , loading = Async
                        , crossOrigin = Just Anonymous
                        , data = [ ( "repo", "me/blog" ), ( "category", "Comments" ), ( "input-position", "top" ) ]
                        }
                    )
                    |> Expect.equal "<script src=\"https://giscus.app/client.js\" async crossorigin=\"anonymous\" data-repo=\"me/blog\" data-category=\"Comments\" data-input-position=\"top\"></script>"
        , test "a data attribute's value is escaped and cannot end the tag" <|
            \_ ->
                render (Head.script { src = "https://cdn.example/a.js", loading = Defer, crossOrigin = Nothing, data = [ ( "x", "a\"b&c<d\ne>'" ) ] })
                    |> Expect.equal "<script src=\"https://cdn.example/a.js\" defer data-x=\"a&quot;b&amp;c&lt;d\ne&gt;&#39;\"></script>"
        , test "a script of the site is linked by its hashed path, under the base path" <|
            \_ ->
                renderWithScripts (Dict.fromList [ ( "js/search.js", "js/search.0123abcd.js" ) ]) (script "/js/search.js" Defer)
                    |> Expect.equal "<script src=\"/blog/js/search.0123abcd.js\" defer></script>"
        , test "a full URL is linked as given even when its path is a script of the site" <|
            \_ ->
                renderWithScripts (Dict.fromList [ ( "js/search.js", "js/search.0123abcd.js" ) ]) (script "https://example.com/js/search.js" Defer)
                    |> Expect.equal "<script src=\"https://example.com/js/search.js\" defer></script>"
        , test "a data attribute with a bad name is left out" <|
            \_ ->
                render (Head.script { src = "https://cdn.example/a.js", loading = Defer, crossOrigin = Nothing, data = [ ( "Repo", "a" ), ( "ok", "b" ), ( "a b", "c" ) ] })
                    |> Expect.equal "<script src=\"https://cdn.example/a.js\" defer data-ok=\"b\"></script>"
        , test "a script has no problems as HTML" <|
            \_ ->
                Internal.toHtml { origin = "https://example.com", basePath = "/blog/", stylesheets = Dict.empty, scripts = Dict.empty, url = Nothing } (script "https://cdn.example/a.js" Defer)
                    |> List.concatMap InternalHtml.problems
                    |> Expect.equal []
        , test "a script's relative path is reported, and the tag left out" <|
            \_ ->
                ( Internal.problems (script "js/search.js" Defer), render (script "js/search.js" Defer) )
                    |> Expect.equal ( [ { function = "Head.script", path = "js/search.js" } ], "" )
        ]


renderingTests : Test
renderingTests =
    describe "rendering"
        [ test "a description is a meta tag, escaped" <|
            \_ ->
                render (Head.description "Say \"hi\" & <b>")
                    |> Expect.equal "<meta name=\"description\" content=\"Say &quot;hi&quot; &amp; &lt;b&gt;\">"
        , test "the canonical link is the page's absolute URL, under the base path" <|
            \_ ->
                render Head.canonical
                    |> Expect.equal "<link rel=\"canonical\" href=\"https://example.com/blog/posts/a/\">"
        , test "a website's Open Graph tags leave out what is not given" <|
            \_ ->
                render (Head.openGraph { title = "A", description = Nothing, image = Nothing, kind = Website })
                    |> Expect.equal
                        (String.concat
                            [ "<meta property=\"og:title\" content=\"A\">"
                            , "<meta property=\"og:url\" content=\"https://example.com/blog/posts/a/\">"
                            , "<meta property=\"og:type\" content=\"website\">"
                            ]
                        )
        , test "an article's Open Graph tags include its times in UTC" <|
            \_ ->
                render
                    (Head.openGraph
                        { title = "A"
                        , description = Just "About A"
                        , image = Just "/cover.png"
                        , kind = Article { published = novemberThirtieth, modified = Just decemberFirst }
                        }
                    )
                    |> Expect.equal
                        (String.concat
                            [ "<meta property=\"og:title\" content=\"A\">"
                            , "<meta property=\"og:description\" content=\"About A\">"
                            , "<meta property=\"og:image\" content=\"https://example.com/blog/cover.png\">"
                            , "<meta property=\"og:url\" content=\"https://example.com/blog/posts/a/\">"
                            , "<meta property=\"og:type\" content=\"article\">"
                            , "<meta property=\"article:published_time\" content=\"2026-11-29T23:00:00Z\">"
                            , "<meta property=\"article:modified_time\" content=\"2026-12-01T00:00:00Z\">"
                            ]
                        )
        , test "a Twitter card names its kind" <|
            \_ ->
                ( render (Head.twitterCard Summary), render (Head.twitterCard SummaryLargeImage) )
                    |> Expect.equal
                        ( "<meta name=\"twitter:card\" content=\"summary\">"
                        , "<meta name=\"twitter:card\" content=\"summary_large_image\">"
                        )
        , test "feeds are alternate links with their type and title" <|
            \_ ->
                ( render (Head.rssFeed { title = "Posts", path = "/rss.xml" })
                , render (Head.atomFeed { title = "Posts", path = "/atom.xml" })
                )
                    |> Expect.equal
                        ( "<link rel=\"alternate\" type=\"application/rss+xml\" title=\"Posts\" href=\"/blog/rss.xml\">"
                        , "<link rel=\"alternate\" type=\"application/atom+xml\" title=\"Posts\" href=\"/blog/atom.xml\">"
                        )
        , test "any other meta tag has a name and content" <|
            \_ ->
                render (Head.meta { name = "author", content = "Ada" })
                    |> Expect.equal "<meta name=\"author\" content=\"Ada\">"
        ]


pathTests : Test
pathTests =
    describe "paths"
        [ test "a site path gets the base path" <|
            \_ ->
                render (Head.stylesheet "/style.css")
                    |> Expect.equal "<link rel=\"stylesheet\" href=\"/blog/style.css\">"
        , test "a stylesheet is linked by its hashed path, in its folder, under the base path" <|
            \_ ->
                let
                    stylesheets : Dict String String
                    stylesheets =
                        Dict.fromList [ ( "style.css", "style.0123abcd.css" ), ( "css/site.css", "css/site.0123abcd.css" ) ]
                in
                ( renderWith stylesheets (Head.stylesheet "/style.css")
                , renderWith stylesheets (Head.stylesheet "/css/site.css")
                )
                    |> Expect.equal
                        ( "<link rel=\"stylesheet\" href=\"/blog/style.0123abcd.css\">"
                        , "<link rel=\"stylesheet\" href=\"/blog/css/site.0123abcd.css\">"
                        )
        , test "a space in a stylesheet's name is encoded in its link, though it is found by its name on disk" <|
            \_ ->
                renderWith (Dict.fromList [ ( "my theme.css", "my theme.0123abcd.css" ) ]) (Head.stylesheet "/my theme.css")
                    |> Expect.equal "<link rel=\"stylesheet\" href=\"/blog/my%20theme.0123abcd.css\">"
        , test "a full URL is linked as given even when its path is a stylesheet" <|
            \_ ->
                renderWith (Dict.fromList [ ( "x.css", "x.0123abcd.css" ) ]) (Head.stylesheet "https://cdn.example/x.css")
                    |> Expect.equal "<link rel=\"stylesheet\" href=\"https://cdn.example/x.css\">"
        , test "an icon gets the base path and its media type" <|
            \_ ->
                render (Head.icon { path = "/favicon.svg", mediaType = "image/svg+xml" })
                    |> Expect.equal "<link rel=\"icon\" href=\"/blog/favicon.svg\" type=\"image/svg+xml\">"
        , test "an http or https URL is used as given" <|
            \_ ->
                ( render (Head.stylesheet "https://cdn.example.com/x.css")
                , render (Head.openGraph { title = "A", description = Nothing, image = Just "http://example.org/a.png", kind = Website })
                )
                    |> Expect.equal
                        ( "<link rel=\"stylesheet\" href=\"https://cdn.example.com/x.css\">"
                        , String.concat
                            [ "<meta property=\"og:title\" content=\"A\">"
                            , "<meta property=\"og:image\" content=\"http://example.org/a.png\">"
                            , "<meta property=\"og:url\" content=\"https://example.com/blog/posts/a/\">"
                            , "<meta property=\"og:type\" content=\"website\">"
                            ]
                        )
        ]


problemTests : Test
problemTests =
    describe "problems"
        [ test "reports nothing for site paths and full URLs" <|
            \_ ->
                [ Head.stylesheet "/style.css"
                , Head.rssFeed { title = "Posts", path = "https://example.org/rss.xml" }
                , Head.openGraph { title = "A", description = Nothing, image = Just "/cover.png", kind = Website }
                ]
                    |> List.concatMap Internal.problems
                    |> Expect.equal []
        , test "reports a relative path, a path to another host and any other URL" <|
            \_ ->
                [ Head.stylesheet "style.css"
                , Head.atomFeed { title = "Posts", path = "//cdn.example.com/atom.xml" }
                , Head.openGraph { title = "A", description = Nothing, image = Just "data:image/png;base64,AAAA", kind = Website }
                ]
                    |> List.concatMap Internal.problems
                    |> Expect.equal
                        [ { function = "Head.stylesheet", path = "style.css" }
                        , { function = "Head.atomFeed", path = "//cdn.example.com/atom.xml" }
                        , { function = "Head.openGraph", path = "data:image/png;base64,AAAA" }
                        ]
        , test "reports a group feed's pattern without a leading slash, by the function given it" <|
            \_ ->
                [ Head.groupRssFeed { title = "x", pattern = "tags/:group/feed.xml" } "Elm"
                , Head.groupAtomFeed { title = "x", pattern = "tags/:group/atom.xml" } "Elm"
                ]
                    |> List.concatMap Internal.problems
                    |> Expect.equal
                        [ { function = "Head.groupRssFeed", path = "tags/:group/feed.xml" }
                        , { function = "Head.groupAtomFeed", path = "tags/:group/atom.xml" }
                        ]
        , test "reports an icon path without a leading slash" <|
            \_ ->
                Internal.problems (Head.icon { path = "favicon.svg", mediaType = "image/svg+xml" })
                    |> Expect.equal [ { function = "Head.icon", path = "favicon.svg" } ]
        , test "leaves out a tag whose path is not valid" <|
            \_ ->
                render (Head.stylesheet "style.css")
                    |> Expect.equal ""
        ]


novemberThirtieth : Date
novemberThirtieth =
    Date.fromProtocol
        { posix = Time.millisToPosix 1795993200000
        , isoDate = "2026-11-30"
        , year = 2026
        , month = Time.Nov
        , day = 30
        }


decemberFirst : Date
decemberFirst =
    Date.fromProtocol
        { posix = Time.millisToPosix 1796083200000
        , isoDate = "2026-12-01"
        , year = 2026
        , month = Time.Dec
        , day = 1
        }
