module Sheaf.LocalLinksTest exposing (suite)

import Expect
import Json.Encode exposing (Value)
import RenderFixtures exposing (Source, footnoteDefinition, footnoteReference, heading, leafDirective, link, linkAt, markdownLinkWithFragment, page, paragraph, post, postRoute, posts, render, request, requestUnder, requestWithLinks, requestWithScripts, requestWithStylesheets, span, textNode, titles)
import Sheaf.Head as Head
import Sheaf.Html as Html
import Sheaf.Html.Attributes as Attributes
import Sheaf.Internal.Protocol exposing (Diagnostic, Severity(..))
import Sheaf.Route as Route exposing (Route)
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "Sheaf.Internal.LocalLinks"
        [ pathTests
        , fragmentTests
        , basePathTests
        , escapeTests
        , skippedTests
        ]


{-| A post whose body is `nodes`.
-}
postWith : String -> List Value -> Source
postWith slug nodes =
    let
        written : Source
        written =
            post slug
    in
    { written | body = [ paragraph nodes ] }


{-| A dated post, which listings can list.
-}
datedPost : String -> Source
datedPost slug =
    let
        written : Source
        written =
            post slug
    in
    { written | date = Just "2026-11-01" }


about : Route
about =
    Route.single "/about/" (page [])


{-| A page that links to `href` with a plain `href` attribute.
-}
linkingTo : String -> Route
linkingTo href =
    Route.single "/" (page [ Html.a [ Attributes.href href ] [ Html.text "x" ] ])


{-| A page at `/guide/cli/` with a heading whose id is `exit-codes`.
-}
cliGuide : Route
cliGuide =
    Route.single "/guide/cli/" (page [ Html.h2 [ Attributes.id "exit-codes" ] [ Html.text "Exit codes" ] ])


{-| The diagnostics of a site at the root of its domain whose one post has the
Markdown `nodes`.
-}
diagnosticsAtRoot : List Route -> List Value -> List Diagnostic
diagnosticsAtRoot routes nodes =
    requestUnder "/" [ "posts" ] [ postWith "hello" nodes ]
        |> render (postRoute :: routes)
        |> .diagnostics


inPost : String -> Maybe String -> Diagnostic
inPost message hint =
    { severity = Error
    , title = "BROKEN LINK"
    , message = message
    , sourcePath = Just "content/posts/hello.md"
    , span = Just (span 4 3 11)
    , hint = hint
    }


missingFragment : String -> Maybe String -> Diagnostic
missingFragment message hint =
    { severity = Error
    , title = "MISSING FRAGMENT"
    , message = message
    , sourcePath = Just "content/posts/hello.md"
    , span = Just (span 4 3 11)
    , hint = hint
    }


fromTemplate : String -> String -> Maybe String -> Diagnostic
fromTemplate title message hint =
    { severity = Error
    , title = title
    , message = message
    , sourcePath = Nothing
    , span = Nothing
    , hint = hint
    }



-- PATHS


pathTests : Test
pathTests =
    describe "paths"
        [ test "a Markdown link to no page is reported at its destination, suggesting a page" <|
            \_ ->
                diagnosticsAtRoot [ about ] [ linkAt "/abuot/" (span 4 3 11) ]
                    |> Expect.equal [ inPost "This document links to `/abuot/`, but the site has no page or file there." (Just "Did you mean `/about/`?") ]
        , test "a link to a page, with or without its trailing slash, or to one of its queries passes" <|
            \_ ->
                diagnosticsAtRoot [ about ] [ link "/about/", link "/about", link "/about/index.html", link "/about/?page=2", link "?page=2", link "" ]
                    |> Expect.equal []
        , test "a link to the home page passes" <|
            \_ ->
                diagnosticsAtRoot [ Route.single "/" (page []) ] [ link "/", link "../../" ]
                    |> Expect.equal []
        , test "a path that differs only in case is broken, as it is on Linux hosts" <|
            \_ ->
                diagnosticsAtRoot [ about ] [ linkAt "/About/" (span 4 3 11) ]
                    |> Expect.equal [ inPost "This document links to `/About/`, but the site has no page or file there." (Just "Did you mean `/about/`?") ]
        , test "a relative link is resolved against the document's page" <|
            \_ ->
                diagnosticsAtRoot [ Route.single "/posts/" (page []) ] [ link "../", linkAt "../nope/" (span 4 3 11) ]
                    |> Expect.equal [ inPost "This document links to `../nope/`, but the site has no page or file there." Nothing ]
        , test "links to the files the host writes, redirects, feeds and the sitemap pass" <|
            \_ ->
                let
                    aliased : Source
                    aliased =
                        postWith "hello" [ link "/report.pdf", link "/old/", link "/sitemap.xml", link "/robots.txt", link "/404.html" ]
                in
                requestWithLinks { basePath = "/", files = [ "report.pdf", "robots.txt" ], uncheckedPaths = [] } [ "posts" ] [ { aliased | aliases = [ "/old/" ] } ]
                    |> render [ postRoute, Route.notFound (page []) ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "a template link is reported once for all the pages of its route" <|
            \_ ->
                request [ "posts" ] [ datedPost "a", datedPost "b", datedPost "c" ]
                    |> render [ Route.paginated "/" { perPage = 1 } posts (\_ -> page [ Html.a [ Attributes.siteHref "/nope/" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK" "While rendering 3 pages from the route `/` (the first is `/`), a link points to `/blog/nope/`, but the site has no page or file there." Nothing ]
        , test "a template link to a file written by the host passes" <|
            \_ ->
                requestWithLinks { basePath = "/blog/", files = [ "cv.pdf", "_sheaf/images/h-480.webp" ], uncheckedPaths = [] } [] []
                    |> render [ Route.single "/" (page [ Html.a [ Attributes.siteHref "/cv.pdf" ] [ Html.img [ Attributes.siteSrc "/_sheaf/images/h-480.webp" ] [] ] ]) ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "a head tag's path is checked, but not a stylesheet's, which has its own check" <|
            \_ ->
                requestWithStylesheets [ ( "style.css", "style.1.css" ) ] [] []
                    |> render
                        [ Route.single "/"
                            { title = "Home"
                            , head = [ Head.stylesheet "/style.css", Head.icon { path = "/icon.png", mediaType = "image/png" } ]
                            , body = []
                            }
                        ]
                    |> .diagnostics
                    |> Expect.equal [ fromTemplate "BROKEN LINK" "While rendering `/` from the route `/`, a link points to `/blog/icon.png`, but the site has no page or file there." Nothing ]
        , test "a missing stylesheet is only an unknown stylesheet" <|
            \_ ->
                requestWithStylesheets [] [] []
                    |> render [ Route.single "/" { title = "Home", head = [ Head.stylesheet "/styel.css" ], body = [] } ]
                    |> titles
                    |> Expect.equal [ "UNKNOWN STYLESHEET" ]
        ]



-- FRAGMENTS


fragmentTests : Test
fragmentTests =
    describe "fragments"
        [ test "a fragment no element has is reported, suggesting an id of the page" <|
            \_ ->
                diagnosticsAtRoot [ cliGuide ] [ linkAt "/guide/cli/#exit-cdoes" (span 4 3 11) ]
                    |> Expect.equal
                        [ missingFragment "This document links to `/guide/cli/#exit-cdoes`, but that page has no element with the id `exit-cdoes`." (Just "Did you mean `exit-codes`?") ]
        , test "a fragment of an id on the page passes, and so do `#` and `#top`" <|
            \_ ->
                diagnosticsAtRoot [ cliGuide ] [ link "/guide/cli/#exit-codes", link "#", link "#top", link "/guide/cli/#" ]
                    |> Expect.equal []
        , test "a fragment of the document's own page is checked against its headings" <|
            \_ ->
                let
                    hello : Source
                    hello =
                        post "hello"
                in
                requestUnder "/" [ "posts" ] [ { hello | body = [ heading 2 "setup" [ textNode "Setup" ], paragraph [ link "#setup", linkAt "#stup" (span 4 3 11) ] ] } ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal [ missingFragment "This document links to `#stup`, but that page has no element with the id `stup`." (Just "Did you mean `setup`?") ]
        , test "a link to a document's fragment is reported once, at its destination, whichever pages show it" <|
            \_ ->
                let
                    linking : Source
                    linking =
                        datedPost "linking"

                    hello : Source
                    hello =
                        datedPost "hello"
                in
                requestUnder "/" [ "posts" ] [ { linking | body = [ paragraph [ markdownLinkWithFragment "posts/hello" "stup" (span 4 3 11) ] ] }, { hello | body = [ heading 2 "setup" [ textNode "Setup" ] ] } ]
                    |> render [ postRoute, Route.allItems "/" posts (\documents -> page (List.concatMap .body documents)) ]
                    |> .diagnostics
                    |> Expect.equal
                        [ { severity = Error
                          , title = "MISSING FRAGMENT"
                          , message = "This document links to `posts:hello#stup`, but that page has no element with the id `stup`."
                          , sourcePath = Just "content/posts/linking.md"
                          , span = Just (span 4 3 11)
                          , hint = Just "Did you mean `setup`?"
                          }
                        ]
        , test "a relative link of a document without a page is reported once, though each page that shows it resolves it differently" <|
            \_ ->
                let
                    hello : Source
                    hello =
                        datedPost "hello"
                in
                requestUnder "/" [ "posts" ] [ { hello | body = [ paragraph [ linkAt "nope/" (span 4 3 11) ] ] } ]
                    |> render
                        [ Route.single "/one/nop/" (page [])
                        , Route.allItems "/one/" posts (\documents -> page (List.concatMap .body documents))
                        , Route.allItems "/two/" posts (\documents -> page (List.concatMap .body documents))
                        ]
                    |> .diagnostics
                    |> Expect.equal [ inPost "This document links to `nope/`, but the site has no page or file there." (Just "Did you mean `/one/nop/`?") ]
        , test "footnote references and back links pass" <|
            \_ ->
                diagnosticsAtRoot [] [ footnoteReference "note%201", footnoteDefinition "note%201" "A note." ]
                    |> Expect.equal []
        , test "a fragment into a page whose head links a script is not checked" <|
            \_ ->
                requestWithScripts [ ( "app.js", "app.1.js" ) ] [] []
                    |> render
                        [ Route.single "/search/" { title = "Search", head = [ Head.script { src = "/app.js", loading = Head.Defer, crossOrigin = Nothing, data = [] } ], body = [] }
                        , Route.single "/" (page [ Html.a [ Attributes.siteHref "/search/#results" ] [] ])
                        ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "a fragment into the page of a document whose Markdown was recovered is not checked" <|
            \_ ->
                let
                    hello : Source
                    hello =
                        postWith "hello" [ link "#gone" ]
                in
                requestUnder "/" [ "posts" ] [ { hello | recovered = True } ]
                    |> render [ postRoute, linkingTo "/posts/hello/#gone" ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "a fragment into a redirect page or a static file is not checked" <|
            \_ ->
                let
                    aliased : Source
                    aliased =
                        postWith "hello" [ link "/old/#a", link "/demo.html#b" ]
                in
                requestWithLinks { basePath = "/", files = [ "demo.html" ], uncheckedPaths = [] } [ "posts" ] [ { aliased | aliases = [ "/old/" ] } ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal []
        ]



-- BASE PATH


basePathTests : Test
basePathTests =
    describe "base path"
        [ test "a Markdown path that starts with the base path is told to leave it out" <|
            \_ ->
                request [ "posts" ] [ postWith "hello" [ linkAt "/blog/about/" (span 4 3 11) ] ]
                    |> render [ postRoute, about ]
                    |> .diagnostics
                    |> Expect.equal [ inPost "This document links to `/blog/about/`, but the site has no page or file there." (Just "Paths in Markdown start at the site root; leave out the base path `/blog/`.") ]
        , test "a site path in a template that starts with the base path is told that siteHref adds it" <|
            \_ ->
                request [] []
                    |> render [ about, Route.single "/" (page [ Html.a [ Attributes.siteHref "/blog/about/" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK"
                            "While rendering `/` from the route `/`, a link points to `/blog/blog/about/`, but the site has no page or file there."
                            (Just "`siteHref` adds the base path `/blog/`; leave it out of the path.")
                        ]
        , test "a raw href that repeats the base path is told to write it once" <|
            \_ ->
                request [] []
                    |> render [ about, linkingTo "/blog/blog/about/" ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK"
                            "While rendering `/` from the route `/`, a link points to `/blog/blog/about/`, but the site has no page or file there."
                            (Just "The path has the base path `/blog/` twice; write it once, or use `siteHref`, which adds it.")
                        ]
        , test "a template link outside the base path leaves the site" <|
            \_ ->
                request [] []
                    |> render [ about, linkingTo "/about/" ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK"
                            "While rendering `/` from the route `/`, a link to `/about/` leaves the site, which is served under `/blog/`."
                            (Just "Use `siteHref` for a page of this site, or a full URL for another site on the same domain.")
                        ]
        , test "a Markdown link that climbs out of the base path leaves the site" <|
            \_ ->
                request [ "posts" ] [ postWith "hello" [ linkAt "/../../x/" (span 4 3 11) ] ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal
                        [ inPost "This document's link to `/../../x/` leaves the site, which is served under `/blog/`."
                            (Just "Write the path from the site root without the base path, such as `/about/`, or a full URL for another site on the same domain.")
                        ]
        , test "a Markdown link is named as written, and a page suggested without the base path" <|
            \_ ->
                request [ "posts" ] [ postWith "hello" [ linkAt "/abuot/" (span 4 3 11) ] ]
                    |> render [ postRoute, about ]
                    |> .diagnostics
                    |> Expect.equal [ inPost "This document links to `/abuot/`, but the site has no page or file there." (Just "Did you mean `/about/`?") ]
        , test "a relative Markdown link is named as written, and a page suggested from the site root" <|
            \_ ->
                request [ "posts" ] [ postWith "hello" [ linkAt "../hellp/" (span 4 3 11) ] ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal [ inPost "This document links to `../hellp/`, but the site has no page or file there." (Just "Did you mean `/posts/hello/`?") ]
        , test "a site path in a template is suggested a page without the base path, which siteHref adds" <|
            \_ ->
                request [] []
                    |> render [ about, Route.single "/" (page [ Html.a [ Attributes.siteHref "/abuot/" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK"
                            "While rendering `/` from the route `/`, a link points to `/blog/abuot/`, but the site has no page or file there."
                            (Just "Did you mean `/about/`?")
                        ]
        , test "a plain href in a template is suggested a page with the base path" <|
            \_ ->
                request [] []
                    |> render [ about, linkingTo "/blog/abuot/" ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromTemplate "BROKEN LINK"
                            "While rendering `/` from the route `/`, a link points to `/blog/abuot/`, but the site has no page or file there."
                            (Just "Did you mean `/blog/about/`?")
                        ]
        , test "the base path without its trailing slash is the home page" <|
            \_ ->
                request [] []
                    |> render [ linkingTo "/blog" ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "full URLs, other schemes and other hosts are not checked" <|
            \_ ->
                request [] []
                    |> render [ Route.single "/" (page [ Html.a [ Attributes.href "https://example.com/nope/" ] [], Html.a [ Attributes.href "mailto:a@b.c" ] [], Html.a [ Attributes.href "//cdn.example/x" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal []
        ]



-- ESCAPES


escapeTests : Test
escapeTests =
    describe "escapes"
        [ test "an encoded path matches the folder it decodes to" <|
            \_ ->
                diagnosticsAtRoot [ Route.single "/tags/c++/" (page []) ] [ link "/tags/c%2B%2B/" ]
                    |> Expect.equal []
        , test "an encoded fragment matches the id it decodes to" <|
            \_ ->
                diagnosticsAtRoot [ Route.single "/menu/" (page [ Html.h2 [ Attributes.id "café" ] [] ]) ] [ link "/menu/#caf%C3%A9" ]
                    |> Expect.equal []
        , test "a path that does not decode is compared as written" <|
            \_ ->
                requestWithLinks { basePath = "/", files = [ "100%.txt" ], uncheckedPaths = [] } [] []
                    |> render [ linkingTo "/100%.txt" ]
                    |> .diagnostics
                    |> Expect.equal []
        ]



-- SKIPPED


skippedTests : Test
skippedTests =
    describe "skipped"
        [ test "a link under an unchecked path is not checked" <|
            \_ ->
                requestWithLinks { basePath = "/blog/", files = [], uncheckedPaths = [ "/pagefind/" ] } [] []
                    |> render [ Route.single "/" (page [ Html.a [ Attributes.siteHref "/pagefind/pagefind.js#x" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "an unchecked path covers what is under it, not the folder without its slash" <|
            \_ ->
                requestWithLinks { basePath = "/", files = [], uncheckedPaths = [ "/pagefind/" ] } [] []
                    |> render [ linkingTo "/pagefind" ]
                    |> titles
                    |> Expect.equal [ "BROKEN LINK" ]
        , test "a relative link on the 404 page is not checked, as it is served at any URL" <|
            \_ ->
                request [] []
                    |> render [ Route.notFound (page [ Html.a [ Attributes.href "nope/" ] [], Html.a [ Attributes.href "#nowhere" ] [] ]) ]
                    |> .diagnostics
                    |> Expect.equal []
        , test "a site path on the 404 page is checked" <|
            \_ ->
                requestUnder "/" [] []
                    |> render [ Route.notFound (page [ Html.a [ Attributes.href "/nope/" ] [] ]) ]
                    |> titles
                    |> Expect.equal [ "BROKEN LINK" ]
        , test "links are not checked when a route is bad, since its pages are missing" <|
            \_ ->
                requestUnder "/" [ "posts" ] [ postWith "hello" [ link "/nope/" ] ]
                    |> render [ postRoute, Route.single "about" (page []) ]
                    |> titles
                    |> Expect.equal [ "BAD ROUTE" ]
        , test "links are not checked when a document's frontmatter is bad, since its page is missing" <|
            \_ ->
                let
                    untitled : Source
                    untitled =
                        post "untitled"
                in
                requestUnder "/" [ "posts" ] [ postWith "hello" [ link "/posts/untitled/" ], { untitled | frontmatter = [] } ]
                    |> render [ postRoute ]
                    |> titles
                    |> Expect.equal [ "MISSING FIELD" ]
        , test "links are not checked when a document's body is bad, since its page is missing" <|
            \_ ->
                requestUnder "/" [ "posts" ] [ postWith "hello" [ link "/posts/broken/" ], postWith "broken" [ leafDirective "nope" (span 2 1 6) ] ]
                    |> render [ postRoute ]
                    |> titles
                    |> Expect.equal [ "UNKNOWN COMPONENT" ]
        , test "links are not checked when two pages are written at one file" <|
            \_ ->
                requestUnder "/" [] []
                    |> render [ about, about, linkingTo "/nope/" ]
                    |> titles
                    |> Expect.equal [ "DUPLICATE PAGE" ]
        , test "links are not checked when a page is not written for invalid HTML" <|
            \_ ->
                requestUnder "/" [ "posts" ] [ postWith "hello" [ link "/nope/" ] ]
                    |> render [ postRoute, Route.single "/" (page [ Html.a [ Attributes.siteHref "/nope/" ] [], Html.node "my element" [] [] ]) ]
                    |> titles
                    |> Expect.equal [ "INVALID HTML" ]
        ]
