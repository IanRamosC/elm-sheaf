module Sheaf.RenderTest exposing (suite)

import Expect
import Json.Encode as Encode
import RenderFixtures exposing (Source, bodyAt, draft, error, headAt, leafDirective, link, markdownLink, metadata, page, paragraph, paths, post, postMeta, postPage, postRoute, posts, render, renderWithFeeds, request, requestUnder, requestWithScripts, requestWithSlugs, requestWithStylesheets, span, titles, unhighlightedCode)
import Sheaf
import Sheaf.Collection as Collection
import Sheaf.Date as Date
import Sheaf.Document as Document
import Sheaf.Feed as Feed
import Sheaf.Head as Head
import Sheaf.Html as Html
import Sheaf.Html.Attributes as Attributes
import Sheaf.Internal.Protocol exposing (Diagnostic, Response, Severity(..))
import Sheaf.Internal.Render as Render
import Sheaf.Ref as Ref
import Sheaf.Route as Route exposing (Route)
import Test exposing (Test, describe, test)
import Time


suite : Test
suite =
    describe "Sheaf.Internal.Render"
        [ pageTests
        , headTests
        , stylesheetTests
        , scriptTests
        , linkTests
        , frontmatterTests
        , collectionTests
        , linkProblemTests
        , componentProblemTests
        , invalidHtmlTests
        , duplicateTests
        , longNameTests
        , redirectTests
        , badRouteTests
        , badRequestTests
        , siteTests
        ]



-- PAGES


pageTests : Test
pageTests =
    describe "pages"
        [ test "writes an item page at its pattern, without the base path" <|
            \_ ->
                request [ "posts" ] [ post "hello-world" ]
                    |> render [ postRoute ]
                    |> Expect.equal
                        { site = metadata
                        , pages =
                            [ { path = "posts/hello-world/index.html"
                              , html = "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>hello-world</title></head><body><article><h1>hello-world</h1><p>Hi</p></article></body></html>"
                              , aliasOf = Nothing
                              }
                            ]
                        , feeds = []
                        , sitemap = [ { url = "https://example.com/blog/posts/hello-world/", lastModified = Nothing } ]
                        , diagnostics = []
                        }
        , test "gives the template the document's ref, slug and date" <|
            \_ ->
                let
                    dated : Source
                    dated =
                        post "hello-world"
                in
                request [ "posts" ] [ { dated | date = Just "2026-11-23" } ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\document ->
                                page
                                    [ Html.text
                                        (String.join " "
                                            [ Ref.id document.ref
                                            , document.slug
                                            , Maybe.withDefault "" (Maybe.map Date.toIsoDate document.date)
                                            , Maybe.withDefault "" (Maybe.map (Date.toPosix >> Time.posixToMillis >> String.fromInt) document.date)
                                            ]
                                        )
                                    ]
                            )
                        ]
                    |> bodyAt "posts/hello-world/index.html"
                    |> Expect.equal (Just "posts/hello-world hello-world 2026-11-23 1795392000000")
        , test "gives the template the date as the updated date when there is no updated key" <|
            \_ ->
                let
                    dated : Source
                    dated =
                        post "hello-world"
                in
                request [ "posts" ] [ { dated | date = Just "2026-11-23" } ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\document ->
                                page [ Html.text (Maybe.withDefault "" (Maybe.map Date.toIsoDate document.updated)) ]
                            )
                        ]
                    |> bodyAt "posts/hello-world/index.html"
                    |> Expect.equal (Just "2026-11-23")
        , test "gives the template the word count the host sends" <|
            \_ ->
                let
                    long : Source
                    long =
                        post "hello-world"
                in
                request [ "posts" ] [ { long | wordCount = 450 } ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\document ->
                                page [ Html.text (String.fromInt document.wordCount ++ " " ++ String.fromInt (Document.readingTime document)) ]
                            )
                        ]
                    |> bodyAt "posts/hello-world/index.html"
                    |> Expect.equal (Just "450 3")
        , test "renders a code block the host could not highlight as plain lines" <|
            \_ ->
                let
                    hello : Source
                    hello =
                        post "hello-world"
                in
                request [ "posts" ] [ { hello | body = [ unhighlightedCode "elmm" "a < b\nc" ] } ]
                    |> render [ postRoute ]
                    |> bodyAt "posts/hello-world/index.html"
                    |> Maybe.map (String.contains "<code class=\"language-elmm\"><span class=\"line\"><span>a &lt; b</span></span>\n<span class=\"line\"><span>c</span></span></code>")
                    |> Expect.equal (Just True)
        , test "does not render excluded documents" <|
            \_ ->
                request [ "posts" ] [ post "hello-world", draft "secret-plans" ]
                    |> render [ postRoute ]
                    |> paths
                    |> Expect.equal [ "posts/hello-world/index.html" ]
        , test "writes a folder pattern as its index.html and any other pattern as the file" <|
            \_ ->
                request [] []
                    |> render
                        [ Route.single "/" (page [])
                        , Route.single "/about/" (page [])
                        , Route.single "/404.html" (page [])
                        ]
                    |> paths
                    |> Expect.equal [ "index.html", "about/index.html", "404.html" ]
        ]



-- HEAD


headTests : Test
headTests =
    describe "head"
        [ test "every page starts its head with the charset, the viewport and the title" <|
            \_ ->
                request [] []
                    |> render [ Route.single "/" { title = "Home", head = [ Head.description "A site." ], body = [] } ]
                    |> headAt "index.html"
                    |> Expect.equal
                        (Just
                            (String.concat
                                [ "<meta charset=\"utf-8\">"
                                , "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
                                , "<title>Home</title>"
                                , "<meta name=\"description\" content=\"A site.\">"
                                ]
                            )
                        )
        , test "the canonical URL and the Open Graph image are absolute, under the base path" <|
            \_ ->
                request [ "posts" ] [ post "a" ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\document ->
                                { title = document.meta.title
                                , head =
                                    [ Head.canonical
                                    , Head.openGraph { title = document.meta.title, description = Nothing, image = Just "/cover.png", kind = Head.Website }
                                    ]
                                , body = []
                                }
                            )
                        ]
                    |> headAt "posts/a/index.html"
                    |> Maybe.map
                        (\head ->
                            ( String.contains "<link rel=\"canonical\" href=\"https://example.com/blog/posts/a/\">" head
                            , String.contains "<meta property=\"og:image\" content=\"https://example.com/blog/cover.png\">" head
                            )
                        )
                    |> Expect.equal (Just ( True, True ))
        ]



-- LINKS


homeLinkingTo : String -> Route
homeLinkingTo id =
    Route.single "/" (page [ Sheaf.link (Ref.fromId id) [ Html.text "Hello" ] ])


linkTests : Test
linkTests =
    describe "links"
        [ test "a Sheaf.link points at the item page, under the base path" <|
            \_ ->
                request [ "posts" ] [ post "hello-world" ]
                    |> render [ homeLinkingTo "posts/hello-world", postRoute ]
                    |> bodyAt "index.html"
                    |> Expect.equal (Just "<a href=\"/blog/posts/hello-world/\">Hello</a>")
        , test "a Markdown link points at the item page, under the base path" <|
            \_ ->
                let
                    linking : Source
                    linking =
                        post "linking"
                in
                request [ "posts" ] [ post "hello-world", { linking | body = [ paragraph [ markdownLink "posts/hello-world" (span 5 1 10) ] ] } ]
                    |> render [ postRoute ]
                    |> bodyAt "posts/linking/index.html"
                    |> Expect.equal (Just "<article><h1>linking</h1><p><a href=\"/blog/posts/hello-world/\">link</a></p></article>")
        , test "Markdown link paths get the base path and relative ones are resolved against the document's page" <|
            \_ ->
                let
                    linking : Source
                    linking =
                        post "linking"
                in
                request [ "posts" ] [ { linking | date = Just "2026-11-01", body = [ paragraph [ link "/about/", link "#setup", link "../hello-world/" ] ] } ]
                    |> render [ postRoute, Route.allItems "/" posts (\documents -> page (List.concatMap .body documents)) ]
                    |> Expect.all
                        [ bodyAt "posts/linking/index.html"
                            >> Expect.equal (Just "<article><h1>linking</h1><p><a href=\"/blog/about/\">link</a><a href=\"/blog/posts/linking/#setup\">link</a><a href=\"/blog/posts/hello-world/\">link</a></p></article>")
                        , bodyAt "index.html"
                            >> Expect.equal (Just "<p><a href=\"/blog/about/\">link</a><a href=\"/blog/posts/linking/#setup\">link</a><a href=\"/blog/posts/hello-world/\">link</a></p>")
                        ]
        , test "a Markdown link of a document without a page of its own is relative to wherever it is shown" <|
            \_ ->
                let
                    linking : Source
                    linking =
                        post "linking"
                in
                request [ "posts" ] [ { linking | date = Just "2026-11-01", body = [ paragraph [ link "/about/", link "#setup" ] ] } ]
                    |> render [ Route.allItems "/" posts (\documents -> page (List.concatMap .body documents)) ]
                    |> bodyAt "index.html"
                    |> Expect.equal (Just "<p><a href=\"/blog/about/\">link</a><a href=\"#setup\">link</a></p>")
        , test "the first item route of a collection gives its URLs" <|
            \_ ->
                request [ "posts" ] [ post "hello-world" ]
                    |> render
                        [ homeLinkingTo "posts/hello-world"
                        , postRoute
                        , Route.eachItem "/archive/:slug/" posts postPage
                        ]
                    |> bodyAt "index.html"
                    |> Expect.equal (Just "<a href=\"/blog/posts/hello-world/\">Hello</a>")
        , test "a site path in an attribute gets the base path" <|
            \_ ->
                request [] []
                    |> render [ Route.single "/" (page [ Html.a [ Attributes.siteHref "/archive/" ] [ Html.img [ Attributes.siteSrc "/cover.png" ] [] ] ]) ]
                    |> bodyAt "index.html"
                    |> Expect.equal (Just "<a href=\"/blog/archive/\"><img src=\"/blog/cover.png\"></a>")
        , test "Sheaf.Html.toString renders a link that is not resolved without an href" <|
            \_ ->
                Sheaf.link (Ref.fromId "posts/hello-world") [ Html.text "Hello" ]
                    |> Html.toString
                    |> Expect.equal "<a>Hello</a>"
        ]



-- FRONTMATTER


frontmatterTests : Test
frontmatterTests =
    let
        badTags : Source
        badTags =
            post "hello-world"

        source : Source
        source =
            { badTags
                | frontmatter = [ ( "title", Encode.string "Hello" ), ( "tags", Encode.list identity [ Encode.string "elm", Encode.int 42 ] ) ]
                , positions = [ ( "tags", span 3 7 16 ), ( "tags.0", span 3 8 11 ), ( "tags.1", span 3 13 15 ) ]
            }
    in
    describe "frontmatter"
        [ test "a problem is located at the value, in the document's file, and its page is not written" <|
            \_ ->
                request [ "posts" ] [ source ]
                    |> render [ postRoute ]
                    |> Expect.equal
                        { site = metadata
                        , pages = []
                        , feeds = []
                        , sitemap = []
                        , diagnostics =
                            [ { severity = Error
                              , title = "BAD FRONTMATTER"
                              , message = "The `tags` field should be a list of strings, but its second item is a number."
                              , sourcePath = Just "content/posts/hello-world.md"
                              , span = Just (span 3 13 15)
                              , hint = Nothing
                              }
                            ]
                        }
        , test "a problem is reported once when two routes use the document" <|
            \_ ->
                request [ "posts" ] [ source ]
                    |> render [ postRoute, Route.eachItem "/archive/:slug/" posts postPage ]
                    |> titles
                    |> Expect.equal [ "BAD FRONTMATTER" ]
        ]



-- COLLECTIONS


collectionTests : Test
collectionTests =
    describe "collections"
        [ test "a misspelled collection is reported from both sides, each suggesting the other" <|
            \_ ->
                request [ "notes" ] []
                    |> render [ Route.eachItem "/notes/:slug/" (Collection.named "notse" postMeta) postPage ]
                    |> .diagnostics
                    |> Expect.equal
                        [ { severity = Error
                          , title = "UNKNOWN COLLECTION"
                          , message = "A route uses `Collection.named \"notse\"`, but there is no `content/notse` folder."
                          , sourcePath = Nothing
                          , span = Nothing
                          , hint = Just "Did you mean `notes`?\n\nGit does not keep empty folders: add an empty `content/notse/.gitkeep` file and commit it."
                          }
                        , { severity = Error
                          , title = "UNKNOWN COLLECTION"
                          , message = "The folder `content/notes` is a collection, but no route uses `Collection.named \"notes\"`."
                          , sourcePath = Nothing
                          , span = Nothing
                          , hint = Just "Did you mean `notse`?"
                          }
                        ]
        , test "lists the other names when none is close" <|
            \_ ->
                request [ "posts", "pages" ] []
                    |> render [ postRoute, Route.eachItem "/recipes/:slug/" (Collection.named "recipes" postMeta) postPage ]
                    |> .diagnostics
                    |> List.map .hint
                    |> Expect.equal
                        [ Just "The folders in `content/` are `posts` and `pages`.\n\nGit does not keep empty folders: add an empty `content/recipes/.gitkeep` file and commit it."
                        , Just "The routes use `posts` and `recipes`."
                        ]
        , test "a declared collection without a folder reminds that Git does not keep empty folders" <|
            \_ ->
                request [] []
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> List.map .hint
                    |> Expect.equal
                        [ Just "Git does not keep empty folders: add an empty `content/posts/.gitkeep` file and commit it." ]
        , test "an empty folder still counts as a collection" <|
            \_ ->
                request [ "posts" ] []
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal []
        ]



-- LINK PROBLEMS


linkProblemTests : Test
linkProblemTests =
    let
        linkingToDraft : Source
        linkingToDraft =
            let
                linking : Source
                linking =
                    post "hello-world"
            in
            { linking | body = [ paragraph [ markdownLink "posts/secret-plans" (span 5 3 30) ] ] }

        draftHint : Maybe String
        draftHint =
            Just "Publish it, or remove the link. Drafts and future-dated documents are only built by `sheaf dev` and `sheaf build --drafts`."
    in
    describe "link problems"
        [ test "a Markdown link to a draft is located at the link" <|
            \_ ->
                request [ "posts" ] [ linkingToDraft, draft "secret-plans" ]
                    |> render [ postRoute ]
                    |> Expect.equal
                        { site = metadata
                        , pages = []
                        , feeds = []
                        , sitemap = []
                        , diagnostics =
                            [ { severity = Error
                              , title = "LINK TO DRAFT"
                              , message = "This document links to `posts/secret-plans`, which is not published in this build because it is a draft or dated in the future."
                              , sourcePath = Just "content/posts/hello-world.md"
                              , span = Just (span 5 3 30)
                              , hint = draftHint
                              }
                            ]
                        }
        , test "a Markdown link problem does not hide a frontmatter problem" <|
            \_ ->
                request [ "posts" ]
                    [ { linkingToDraft
                        | frontmatter = [ ( "title", Encode.string "Hello" ), ( "tags", Encode.list identity [ Encode.string "elm", Encode.int 42 ] ) ]
                        , positions = [ ( "tags.1", span 3 13 15 ) ]
                      }
                    , draft "secret-plans"
                    ]
                    |> render [ postRoute ]
                    |> titles
                    |> Expect.equal [ "LINK TO DRAFT", "BAD FRONTMATTER" ]
        , test "a Markdown link problem is reported once when two routes use the document" <|
            \_ ->
                request [ "posts" ] [ linkingToDraft, draft "secret-plans" ]
                    |> render [ postRoute, Route.eachItem "/archive/:slug/" posts postPage ]
                    |> titles
                    |> Expect.equal [ "LINK TO DRAFT" ]
        , test "a Sheaf.link to a draft names the route and the page" <|
            \_ ->
                request [ "posts" ] [ post "hello-world", draft "secret-plans" ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\_ -> page [ Sheaf.link (Ref.fromId "posts/secret-plans") [ Html.text "Plans" ] ])
                        ]
                    |> Expect.equal
                        { site = metadata
                        , pages = []
                        , feeds = []
                        , sitemap = []
                        , diagnostics =
                            [ { severity = Error
                              , title = "LINK TO DRAFT"
                              , message = "While rendering `/posts/hello-world/` from the route `/posts/:slug/`, a `Sheaf.link` points to `posts/secret-plans`, which is not published in this build because it is a draft or dated in the future."
                              , sourcePath = Nothing
                              , span = Nothing
                              , hint = draftHint
                              }
                            ]
                        }
        , test "a Sheaf.linkWith to a draft is reported as a Sheaf.link to it is" <|
            \_ ->
                request [ "posts" ] [ post "hello-world", draft "secret-plans" ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\_ -> page [ Sheaf.linkWith [ Attributes.rel "next" ] (Ref.fromId "posts/secret-plans") [ Html.text "x" ] ])
                        ]
                    |> .diagnostics
                    |> List.map (\diagnostic -> ( diagnostic.title, diagnostic.message ))
                    |> Expect.equal
                        [ ( "LINK TO DRAFT", "While rendering `/posts/hello-world/` from the route `/posts/:slug/`, a `Sheaf.link` points to `posts/secret-plans`, which is not published in this build because it is a draft or dated in the future." ) ]
        , test "a link to a collection without an item route has no page" <|
            \_ ->
                request [ "notes" ] [ { collection = "notes", slug = "hello", date = Nothing, updated = Nothing, excluded = False, recovered = False, frontmatter = [], positions = [], keyPositions = [], aliases = [], image = Nothing, body = [], wordCount = 0 } ]
                    |> render [ homeLinkingTo "notes/hello" ]
                    |> .diagnostics
                    |> List.filter (\diagnostic -> diagnostic.title == "NO PAGE FOR LINK")
                    |> Expect.equal
                        [ { severity = Error
                          , title = "NO PAGE FOR LINK"
                          , message = "While rendering `/` from the route `/`, a `Sheaf.link` points to `notes/hello`, but no route gives the documents of `notes` a page."
                          , sourcePath = Nothing
                          , span = Nothing
                          , hint = Just "Add a `Route.eachItem` route for the `notes` collection."
                          }
                        ]
        , test "a link to a document that does not exist is broken" <|
            \_ ->
                request [ "posts" ] []
                    |> render [ homeLinkingTo "posts/nowhere", postRoute ]
                    |> .diagnostics
                    |> Expect.equal
                        [ error "BROKEN LINK" "While rendering `/` from the route `/`, a `Sheaf.link` points to `posts/nowhere`, but there is no such document." ]
        , test "a linkWith to a document that does not exist is broken as a link is" <|
            \_ ->
                request [ "posts" ] []
                    |> render
                        [ Route.single "/" (page [ Sheaf.linkWith [ Attributes.rel "next" ] (Ref.fromId "posts/nowhere") [ Html.text "x" ] ])
                        , postRoute
                        ]
                    |> .diagnostics
                    |> Expect.equal
                        [ error "BROKEN LINK" "While rendering `/` from the route `/`, a `Sheaf.link` points to `posts/nowhere`, but there is no such document." ]
        , test "a groupLinkWith to a value no document has is reported as a groupLink is" <|
            \_ ->
                let
                    source : Source
                    source =
                        post "hello-world"

                    diagnosticsFor : (List Html.Html -> Html.Html) -> List Diagnostic
                    diagnosticsFor makeLink =
                        requestWithSlugs [] [ "posts" ] [ { source | date = Just "2026-11-01" } ]
                            |> render
                                [ Route.groupedBy "/tags/:group/" { by = always [], perPage = Nothing } posts (\_ _ -> page [])
                                , Route.single "/" (page [ makeLink [ Html.text "x" ] ])
                                ]
                            |> .diagnostics
                in
                diagnosticsFor (Sheaf.groupLinkWith [ Attributes.class "tag" ] "/tags/:group/" "Haskell")
                    |> Expect.all
                        [ Expect.equal (diagnosticsFor (Sheaf.groupLink "/tags/:group/" "Haskell"))
                        , List.map .title >> Expect.equal [ "MISSING SLUG" ]
                        ]
        ]



-- COMPONENT PROBLEMS


componentProblemTests : Test
componentProblemTests =
    describe "component problems"
        [ test "a directive the site has no component for is located in its document" <|
            \_ ->
                let
                    embedding : Source
                    embedding =
                        post "hello-world"
                in
                request [ "posts" ] [ { embedding | body = [ leafDirective "youtube" (span 4 1 18) ] } ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal
                        [ { severity = Error
                          , title = "UNKNOWN COMPONENT"
                          , message = "This document uses a component named `youtube`, but the site has no component with that name."
                          , sourcePath = Just "content/posts/hello-world.md"
                          , span = Just (span 4 1 18)
                          , hint = Just "Add it to the site's `components`, such as `Component.leaf \"youtube\" …`."
                          }
                        ]
        ]



-- INVALID HTML


invalidHtmlTests : Test
invalidHtmlTests =
    describe "invalid HTML"
        [ test "a style element is reported and its page is not written" <|
            \_ ->
                request [] []
                    |> render [ Route.single "/" (page [ Html.node "style" [] [ Html.text "p { color: red }" ] ]) ]
                    |> Expect.equal
                        { site = metadata
                        , pages = []
                        , feeds = []
                        , sitemap = []
                        , diagnostics =
                            [ { severity = Error
                              , title = "INVALID HTML"
                              , message = "While rendering `/` from the route `/`, the template made a `<style>` element, whose content cannot be escaped."
                              , sourcePath = Nothing
                              , span = Nothing
                              , hint = Just "Put styles and scripts in files under `static/` and link to them instead."
                              }
                            ]
                        }
        , test "names a bad tag or attribute" <|
            \_ ->
                request [] []
                    |> render
                        [ Route.single "/about/"
                            (page
                                [ Html.node "my element" [] []
                                , Html.div [ Attributes.attribute "on click" "go()" ] []
                                ]
                            )
                        ]
                    |> .diagnostics
                    |> Expect.equal
                        [ error "INVALID HTML" "While rendering `/about/` from the route `/about/`, the template made an element named `my element`, which is not a valid tag name."
                        , error "INVALID HTML" "While rendering `/about/` from the route `/about/`, the template gave a `<div>` element an attribute named `on click`, which is not a valid attribute name."
                        ]
        , test "a site path that does not start with a single slash is reported and its page is not written" <|
            \_ ->
                request [] []
                    |> render
                        [ Route.single "/"
                            (page
                                [ Html.a [ Attributes.siteHref "archive/" ] []
                                , Html.img [ Attributes.siteSrc "//cdn.example.com/x" ] []
                                ]
                            )
                        ]
                    |> Expect.all
                        [ paths >> Expect.equal []
                        , .diagnostics
                            >> Expect.equal
                                [ sitePathError "While rendering `/` from the route `/`, the template gave a `<a>` element the site path `archive/` for its `href`, but a site path starts with a single `/`."
                                , sitePathError "While rendering `/` from the route `/`, the template gave a `<img>` element the site path `//cdn.example.com/x` for its `src`, but a site path starts with a single `/`."
                                ]
                        ]
        , test "a path in the head that is neither a site path nor a full URL is reported" <|
            \_ ->
                request [] []
                    |> render [ Route.single "/" { title = "Home", head = [ Head.stylesheet "style.css" ], body = [] } ]
                    |> Expect.all
                        [ paths >> Expect.equal []
                        , .diagnostics
                            >> Expect.equal
                                [ { severity = Error
                                  , title = "INVALID HTML"
                                  , message = "While rendering `/` from the route `/`, the template gave `Head.stylesheet` the path `style.css`, but a path in the head is either a site path, which starts with a single `/`, or a full `http://` or `https://` URL."
                                  , sourcePath = Nothing
                                  , span = Nothing
                                  , hint = Just "Write a site path from the root of the site, such as `/style.css`. The base path is added for you."
                                  }
                                ]
                        ]
        ]


sitePathError : String -> Diagnostic
sitePathError message =
    { severity = Error
    , title = "INVALID HTML"
    , message = message
    , sourcePath = Nothing
    , span = Nothing
    , hint = Just "Write a site path from the root of the site, such as `/archive/`. The base path is added for you. For a URL on another host, use `href` or `src`."
    }



-- DUPLICATE PAGES


duplicateTests : Test
duplicateTests =
    describe "duplicate pages"
        [ test "two routes making the same page are reported, and the first one is written" <|
            \_ ->
                request [ "posts" ] [ post "hello-world" ]
                    |> render [ Route.single "/posts/hello-world/" (page [ Html.text "first" ]), postRoute ]
                    |> Expect.all
                        [ .diagnostics
                            >> Expect.equal
                                [ error "DUPLICATE PAGE" "The routes `/posts/hello-world/` and `/posts/:slug/` both make the page `posts/hello-world/index.html`." ]
                        , bodyAt "posts/hello-world/index.html" >> Expect.equal (Just "first")
                        ]
        , test "two routes with the same pattern are two routes" <|
            \_ ->
                let
                    page_ : Source
                    page_ =
                        post "about"
                in
                request [ "posts", "pages" ] [ post "about", { page_ | collection = "pages" } ]
                    |> render
                        [ Route.eachItem "/:slug/" posts postPage
                        , Route.eachItem "/:slug/" (Collection.named "pages" postMeta) postPage
                        ]
                    |> .diagnostics
                    |> Expect.equal
                        [ error "DUPLICATE PAGE" "The routes `/:slug/` and `/:slug/` both make the page `about/index.html`." ]
        ]



-- LONG NAMES


longNameTests : Test
longNameTests =
    let
        tagged : String -> Source
        tagged tag =
            let
                source : Source
                source =
                    post "hello"
            in
            { source
                | date = Just "2026-11-01"
                , frontmatter = ( "tags", Encode.list Encode.string [ tag ] ) :: source.frontmatter
            }

        tagRoute : Route
        tagRoute =
            Route.groupedBy "/tags/:group/" { by = .tags, perPage = Nothing } posts (\_ _ -> page [])

        withTag : String -> Response
        withTag tag =
            requestWithSlugs [ ( tag, tag, tag ) ] [ "posts" ] [ tagged tag ]
                |> render [ tagRoute ]

        titlesFor : String -> List String
        titlesFor tag =
            titles (withTag tag)

        tooLong : String -> String -> Diagnostic
        tooLong shown bytes =
            { severity = Error
            , title = "NAME TOO LONG"
            , message = "The route `/tags/:group/` makes a path with the name `" ++ shown ++ "`, which is " ++ bytes ++ " bytes long. Most file systems allow 255 bytes."
            , sourcePath = Nothing
            , span = Nothing
            , hint = Just "A name in the path comes from the route's pattern or from a frontmatter value, such as a tag. Shorten it."
            }
    in
    describe "long names"
        [ test "a tag whose name is too long is reported and its page left out" <|
            \_ ->
                let
                    tag : String
                    tag =
                        String.repeat 256 "a"
                in
                withTag tag
                    |> Expect.all
                        [ .diagnostics >> Expect.equal [ tooLong (String.repeat 40 "a" ++ "…") "256" ]
                        , paths >> List.filter (String.contains tag) >> Expect.equal []
                        ]
        , test "a long tag on several pages is reported once" <|
            \_ ->
                let
                    tag : String
                    tag =
                        String.repeat 256 "a"

                    pagedRoute : Route
                    pagedRoute =
                        Route.groupedBy "/tags/:group/" { by = .tags, perPage = Just 1 } posts (\_ _ -> page [])

                    second : Source
                    second =
                        tagged tag |> (\source -> { source | slug = "second" })
                in
                requestWithSlugs [ ( tag, tag, tag ) ] [ "posts" ] [ tagged tag, second ]
                    |> render [ pagedRoute ]
                    |> .diagnostics
                    |> List.map .title
                    |> Expect.equal [ "NAME TOO LONG" ]
        , test "a name of 255 bytes is allowed" <|
            \_ ->
                let
                    tag : String
                    tag =
                        String.repeat 255 "a"
                in
                withTag tag
                    |> Expect.all
                        [ .diagnostics >> Expect.equal []
                        , paths >> List.member ("tags/" ++ tag ++ "/index.html") >> Expect.equal True
                        ]
        , test "names are measured in bytes" <|
            \_ ->
                Expect.equal
                    [ [ "NAME TOO LONG" ], [], [ "NAME TOO LONG" ] ]
                    [ titlesFor (String.repeat 128 "ж")
                    , titlesFor (String.repeat 127 "ж")
                    , titlesFor (String.repeat 86 "日")
                    ]
        , test "a long alias is reported" <|
            \_ ->
                let
                    alias : String
                    alias =
                        "/" ++ String.repeat 300 "b" ++ "/"
                in
                request [ "posts" ] [ aliased "new" [ alias ] ]
                    |> render [ postRoute ]
                    |> Expect.all
                        [ .diagnostics
                            >> Expect.equal
                                [ { severity = Error
                                  , title = "NAME TOO LONG"
                                  , message = "The alias `" ++ alias ++ "` of `content/posts/new.md` makes a path with the name `" ++ String.repeat 40 "b" ++ "…`, which is 300 bytes long. Most file systems allow 255 bytes."
                                  , sourcePath = Just "content/posts/new.md"
                                  , span = Nothing
                                  , hint = Just "Shorten the alias."
                                  }
                                ]
                        , paths >> Expect.equal [ "posts/new/index.html" ]
                        ]
        , test "a long feed path is reported" <|
            \_ ->
                let
                    path : String
                    path =
                        "/" ++ String.repeat 256 "f" ++ ".xml"

                    source : Source
                    source =
                        post "a"
                in
                request [ "posts" ] [ { source | date = Just "2026-11-01" } ]
                    |> renderWithFeeds [ postRoute ] [ Feed.fromCollection { rss = path, atom = "/atom.xml", limit = Nothing } posts (\meta -> { title = meta.title, summary = Nothing }) ]
                    |> .diagnostics
                    |> List.map (\diagnostic -> ( diagnostic.title, diagnostic.hint, diagnostic.sourcePath ))
                    |> Expect.equal [ ( "NAME TOO LONG", Nothing, Nothing ) ]
        ]


aliased : String -> List String -> Source
aliased slug aliases =
    let
        source : Source
        source =
            post slug
    in
    { source | aliases = aliases }



-- REDIRECTS


redirectTests : Test
redirectTests =
    let
        redirectTo : String -> String
        redirectTo target =
            "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
                ++ ("<title>Redirecting…</title><meta http-equiv=\"refresh\" content=\"0; url=" ++ target ++ "\">")
                ++ ("<link rel=\"canonical\" href=\"https://example.com" ++ target ++ "\"><meta name=\"robots\" content=\"noindex\">")
                ++ ("</head><body><p>This page has moved to <a href=\"" ++ target ++ "\">" ++ target ++ "</a>.</p></body></html>")

        fromAlias : String -> Diagnostic -> Diagnostic
        fromAlias sourcePath diagnostic =
            { diagnostic | sourcePath = Just sourcePath }
    in
    describe "redirects"
        [ test "an alias writes a redirect page" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/old/" ] ]
                    |> render [ postRoute ]
                    |> .pages
                    |> List.filter (\written -> written.path == "old/index.html")
                    |> Expect.equal
                        [ { path = "old/index.html"
                          , html = redirectTo "/blog/posts/new/"
                          , aliasOf = Just "content/posts/new.md"
                          }
                        ]
        , test "an alias without a slash becomes a folder" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/old", "/old.html" ] ]
                    |> render [ postRoute ]
                    |> paths
                    |> Expect.equal [ "posts/new/index.html", "old/index.html", "old.html" ]
        , test "an alias ending in .html in any case is that file" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/Old.HTML" ] ]
                    |> render [ postRoute ]
                    |> paths
                    |> Expect.equal [ "posts/new/index.html", "Old.HTML" ]
        , test "redirects carry the base path" <|
            \_ ->
                requestUnder "/repo/" [ "posts" ] [ aliased "new" [ "/old/" ] ]
                    |> render [ postRoute ]
                    |> .pages
                    |> List.filter (\written -> written.path == "old/index.html")
                    |> List.map .html
                    |> Expect.equal [ redirectTo "/repo/posts/new/" ]
        , test "redirects are not in the sitemap or feeds" <|
            \_ ->
                let
                    dated : Source
                    dated =
                        aliased "new" [ "/old/" ]
                in
                request [ "posts" ] [ { dated | date = Just "2026-11-23" } ]
                    |> renderWithFeeds [ postRoute ]
                        [ Feed.fromCollection { rss = "/feed.xml", atom = "/atom.xml", limit = Nothing }
                            posts
                            (\meta -> { title = meta.title, summary = Nothing })
                        ]
                    |> Expect.all
                        [ .sitemap >> List.map .url >> Expect.equal [ "https://example.com/blog/posts/new/" ]
                        , .feeds >> List.concatMap .items >> List.map .url >> Expect.equal [ "https://example.com/blog/posts/new/" ]
                        , .diagnostics >> Expect.equal []
                        ]
        , test "an alias clashing with a page is reported" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/posts/other/" ], post "other" ]
                    |> render [ postRoute ]
                    |> Expect.all
                        [ .diagnostics
                            >> Expect.equal
                                [ fromAlias "content/posts/new.md" (error "DUPLICATE PAGE" "The route `/posts/:slug/` and the alias `/posts/other/` of `content/posts/new.md` both make the file `posts/other/index.html`.") ]
                        , bodyAt "posts/other/index.html" >> Expect.equal (Just "<article><h1>other</h1><p>Hi</p></article>")
                        ]
        , test "two documents with the same alias are reported" <|
            \_ ->
                request [ "posts" ] [ aliased "a" [ "/old/" ], aliased "b" [ "/old/" ] ]
                    |> render [ postRoute ]
                    |> .diagnostics
                    |> Expect.equal
                        [ fromAlias "content/posts/b.md" (error "DUPLICATE PAGE" "The alias `/old/` of `content/posts/a.md` and the alias `/old/` of `content/posts/b.md` both make the file `old/index.html`.") ]
        , test "one document's duplicate aliases are one redirect" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/old", "/old/" ] ]
                    |> render [ postRoute ]
                    |> Expect.all
                        [ paths >> Expect.equal [ "posts/new/index.html", "old/index.html" ]
                        , .diagnostics >> Expect.equal []
                        ]
        , test "one document's aliases that differ only in case are one redirect" <|
            \_ ->
                request [ "posts" ] [ aliased "new" [ "/Old/", "/old/" ] ]
                    |> render [ postRoute ]
                    |> Expect.all
                        [ paths >> Expect.equal [ "posts/new/index.html", "Old/index.html" ]
                        , .diagnostics >> Expect.equal []
                        ]
        , test "an alias on a document with no item route" <|
            \_ ->
                let
                    source : Source
                    source =
                        aliased "new" [ "/old/" ]
                in
                request [ "posts" ] [ { source | positions = [ ( "aliases", span 3 10 16 ) ], date = Just "2026-11-23" } ]
                    |> render [ Route.allItems "/posts/" posts (\_ -> page []) ]
                    |> Expect.all
                        [ .diagnostics
                            >> Expect.equal
                                [ { severity = Error
                                  , title = "ALIAS WITHOUT PAGE"
                                  , message = "This document has aliases, but the collection `posts` has no `eachItem` route, so there is no page for them to redirect to."
                                  , sourcePath = Just "content/posts/new.md"
                                  , span = Just (span 3 10 16)
                                  , hint = Just "Add a `Route.eachItem` route for `posts`, or remove `aliases`."
                                  }
                                ]
                        , paths >> Expect.equal [ "posts/index.html" ]
                        ]
        , test "an alias without a page points at the aliases key when it has one" <|
            \_ ->
                let
                    source : Source
                    source =
                        aliased "new" [ "/old/" ]
                in
                request [ "posts" ] [ { source | positions = [ ( "aliases", span 3 10 16 ) ], keyPositions = [ ( "aliases", span 3 1 8 ) ], date = Just "2026-11-23" } ]
                    |> render [ Route.allItems "/posts/" posts (\_ -> page []) ]
                    |> .diagnostics
                    |> List.map .span
                    |> Expect.equal [ Just (span 3 1 8) ]
        , test "an excluded draft writes no redirect" <|
            \_ ->
                let
                    hidden : Source
                    hidden =
                        draft "secret-plans"
                in
                request [ "posts" ] [ post "hello-world", { hidden | aliases = [ "/old/" ] } ]
                    |> render [ postRoute ]
                    |> Expect.all
                        [ paths >> Expect.equal [ "posts/hello-world/index.html" ]
                        , .diagnostics >> Expect.equal []
                        ]
        ]



-- BAD ROUTES


badRouteTests : Test
badRouteTests =
    let
        rejects : String -> String -> Test
        rejects pattern problem =
            test ("rejects `" ++ pattern ++ "`, which " ++ problem) <|
                \_ ->
                    request [ "posts" ] [ post "hello-world" ]
                        |> render [ Route.eachItem pattern posts postPage, Route.single "/" (page []) ]
                        |> Expect.all
                            [ titles >> Expect.equal [ "BAD ROUTE" ]
                            , .diagnostics >> List.map (.message >> String.contains ("`" ++ pattern ++ "`")) >> Expect.equal [ True ]
                            , paths >> Expect.equal [ "index.html" ]
                            ]
    in
    describe "bad routes"
        [ rejects "posts/:slug/" "does not start with a slash"
        , rejects "//posts/:slug/" "has an empty segment"
        , rejects "/posts//:slug/" "has an empty segment in the middle"
        , rejects "/posts/./:slug/" "has a `.` segment"
        , rejects "/posts/../:slug/" "has a `..` segment"
        , rejects "/posts/:slug/?page=1" "has a query"
        , rejects "/posts/:slug/#top" "has a fragment"
        , test "says what a pattern looks like" <|
            \_ ->
                request [] []
                    |> render [ Route.single "//" (page []) ]
                    |> .diagnostics
                    |> Expect.equal
                        [ { severity = Error
                          , title = "BAD ROUTE"
                          , message = "The route `//` has an empty segment, so its pages could not be written."
                          , sourcePath = Nothing
                          , span = Nothing
                          , hint = Just "A pattern starts with `/` and separates its segments with single slashes, as in `/posts/:slug/` or `/humans.txt`."
                          }
                        ]
        , test "accepts the root, folders and files" <|
            \_ ->
                request [ "posts" ] [ post "hello-world" ]
                    |> render [ Route.single "/" (page []), Route.single "/404.html" (page []), postRoute ]
                    |> Expect.all
                        [ .diagnostics >> Expect.equal []
                        , paths >> Expect.equal [ "index.html", "404.html", "posts/hello-world/index.html" ]
                        ]
        ]



-- BAD REQUESTS


badRequestTests : Test
badRequestTests =
    let
        dated : Source
        dated =
            post "hello-world"
    in
    describe "bad requests"
        [ test "a request that does not decode is reported, with no pages" <|
            \_ ->
                Encode.string "nope"
                    |> render [ Route.single "/" (page []) ]
                    |> Expect.all
                        [ titles >> Expect.equal [ "BAD REQUEST" ]
                        , paths >> Expect.equal []
                        ]
        , test "rejects a date that is not on the calendar" <|
            \_ ->
                [ "2026-13-05", "2026-00-05", "2026-02-30", "2025-02-29", "2026-1-5", "soon" ]
                    |> List.map
                        (\isoDate ->
                            request [ "posts" ] [ { dated | date = Just isoDate } ]
                                |> render [ postRoute ]
                                |> titles
                        )
                    |> Expect.equal (List.repeat 6 [ "BAD REQUEST" ])
        , test "accepts the last day of a leap February" <|
            \_ ->
                request [ "posts" ] [ { dated | date = Just "2028-02-29" } ]
                    |> render [ postRoute ]
                    |> titles
                    |> Expect.equal []
        , test "answers a protocol version mismatch with an empty site and no diagnostic, for the host to report" <|
            \_ ->
                Encode.object [ ( "protocolVersion", Encode.int 1 ) ]
                    |> render []
                    |> (\response -> ( response.site, paths response, response.diagnostics ))
                    |> Expect.equal ( metadata, [], [] )
        ]



-- THE SITE METADATA


siteTests : Test
siteTests =
    describe "the site"
        [ test "the response carries the declared metadata" <|
            \_ ->
                request [] []
                    |> render []
                    |> .site
                    |> Expect.equal metadata
        , test "the metadata is sent even when the request is bad" <|
            \_ ->
                Encode.string "nope"
                    |> render []
                    |> .site
                    |> Expect.equal metadata
        , test "withRoutes adds routes after the existing ones" <|
            \_ ->
                request [] []
                    |> Render.render
                        (Sheaf.site { metadata = metadata, routes = [ Route.single "/" (page []) ], feeds = [], components = [] }
                            |> Sheaf.withRoutes [ Route.single "/about/" (page []) ]
                        )
                    |> paths
                    |> Expect.equal [ "index.html", "about/index.html" ]
        ]


scriptTests : Test
scriptTests =
    let
        known : List ( String, String )
        known =
            [ ( "js/search.js", "js/search.0123abcd.js" ), ( "app.mjs", "app.89abcdef.mjs" ) ]

        script : String -> Head.Loading -> List ( String, String ) -> Head.Tag
        script src loading data =
            Head.script { src = src, loading = loading, crossOrigin = Nothing, data = data }

        homeWith : Head.Tag -> Route
        homeWith tag =
            Route.single "/" { title = "Home", head = [ tag ], body = [] }

        diagnosticsFor : Head.Tag -> List Diagnostic
        diagnosticsFor tag =
            requestWithScripts known [] []
                |> render [ homeWith tag ]
                |> .diagnostics

        unknown : String -> Maybe String -> Diagnostic
        unknown path hint =
            { severity = Error
            , title = "UNKNOWN SCRIPT"
            , message = "This page links to the script `" ++ path ++ "`, which isn't a `.js` or `.mjs` file in `static/`.\n\nFound while rendering `/` from the route `/`."
            , sourcePath = Nothing
            , span = Nothing
            , hint = hint
            }

        badAttribute : String -> String -> Diagnostic
        badAttribute message hint =
            { severity = Error
            , title = "BAD SCRIPT ATTRIBUTE"
            , message = "While rendering `/` from the route `/`, the template gave `Head.script` " ++ message
            , sourcePath = Nothing
            , span = Nothing
            , hint = Just hint
            }

        nameHint : String
        nameHint =
            "A data attribute's name is lowercase ASCII letters, digits and hyphens, starting with a letter, and is given without `data-`: `( \"repo\", \"me/blog\" )` renders `data-repo=\"me/blog\"`."
    in
    describe "scripts"
        [ test "a page links the hashed copy of a script, under the base path" <|
            \_ ->
                requestWithScripts known [] []
                    |> render [ homeWith (script "/js/search.js" Head.Defer []) ]
                    |> headAt "index.html"
                    |> Maybe.map (String.contains "<script src=\"/blog/js/search.0123abcd.js\" defer></script>")
                    |> Expect.equal (Just True)
        , test "a full URL is rendered unchanged and never checked" <|
            \_ ->
                requestWithScripts [] [] []
                    |> render [ homeWith (script "https://plausible.io/js/pa-XXXX.js" Head.Async []) ]
                    |> Expect.all
                        [ .diagnostics >> Expect.equal []
                        , headAt "index.html" >> Maybe.map (String.contains "<script src=\"https://plausible.io/js/pa-XXXX.js\" async></script>") >> Expect.equal (Just True)
                        ]
        , test "a script that is not in static/ is unknown, and the closest one is suggested" <|
            \_ ->
                diagnosticsFor (script "/js/serch.js" Head.Defer [])
                    |> Expect.equal [ unknown "/js/serch.js" (Just "Did you mean `/js/search.js`?") ]
        , test "a cache buster makes the path unknown" <|
            \_ ->
                diagnosticsFor (script "/js/search.js?v=2" Head.Defer [])
                    |> Expect.equal [ unknown "/js/search.js?v=2" (Just "Did you mean `/js/search.js`?") ]
        , test "a script that is not close to any lists them all" <|
            \_ ->
                diagnosticsFor (script "/missing.js" Head.Defer [])
                    |> Expect.equal [ unknown "/missing.js" (Just "The scripts in `static/` are `/app.mjs` and `/js/search.js`.") ]
        , test "a site without scripts says where they go" <|
            \_ ->
                requestWithScripts [] [] []
                    |> render [ homeWith (script "/app.js" Head.Defer []) ]
                    |> .diagnostics
                    |> Expect.equal [ unknown "/app.js" (Just "Scripts are `.js` and `.mjs` files under `static/`, linked by their path from the site root.") ]
        , test "a relative path is reported as a head path" <|
            \_ ->
                diagnosticsFor (script "js/search.js" Head.Defer [])
                    |> List.map .title
                    |> Expect.equal [ "INVALID HTML" ]
        , test "a data attribute name must be lowercase letters, digits and hyphens, starting with a letter" <|
            \_ ->
                diagnosticsFor (script "/js/search.js" Head.Defer [ ( "Repo", "a" ), ( "1x", "b" ), ( "a_b", "c" ), ( "ok-2", "d" ) ])
                    |> Expect.equal
                        [ badAttribute "for `/js/search.js` the data attribute name `Repo`, which isn't lowercase ASCII letters, digits and hyphens starting with a letter." nameHint
                        , badAttribute "for `/js/search.js` the data attribute name `1x`, which isn't lowercase ASCII letters, digits and hyphens starting with a letter." nameHint
                        , badAttribute "for `/js/search.js` the data attribute name `a_b`, which isn't lowercase ASCII letters, digits and hyphens starting with a letter." nameHint
                        ]
        , test "a data attribute name is given without data-, and is not empty" <|
            \_ ->
                diagnosticsFor (script "/js/search.js" Head.Defer [ ( "data-x", "a" ), ( "", "b" ) ])
                    |> Expect.equal
                        [ badAttribute "for `/js/search.js` the data attribute name `data-x`, which starts with `data-`, the prefix Sheaf adds." nameHint
                        , badAttribute "for `/js/search.js` an empty data attribute name." nameHint
                        ]
        , test "a data attribute given twice is reported once" <|
            \_ ->
                diagnosticsFor (script "/js/search.js" Head.Defer [ ( "x", "a" ), ( "x", "b" ), ( "x", "c" ) ])
                    |> Expect.equal [ badAttribute "for `/js/search.js` the data attribute `x` more than once." "Give each data attribute once." ]
        , test "a module cannot be loaded as a classic script" <|
            \_ ->
                ( diagnosticsFor (script "/app.mjs" Head.Defer [])
                , diagnosticsFor (script "https://cdn.example/x.mjs?v=2" Head.Async [])
                , diagnosticsFor (script "/app.mjs" Head.Module [])
                )
                    |> Expect.equal
                        ( [ badAttribute "the module `/app.mjs` with `Head.Defer`, but a `.mjs` file is a JavaScript module, which fails to load as a classic script." "Load it with `loading = Head.Module`." ]
                        , [ badAttribute "the module `https://cdn.example/x.mjs?v=2` with `Head.Async`, but a `.mjs` file is a JavaScript module, which fails to load as a classic script." "Load it with `loading = Head.Module`." ]
                        , []
                        )
        , test "a page with a bad script attribute is not written" <|
            \_ ->
                requestWithScripts known [] []
                    |> render [ homeWith (script "/js/search.js" Head.Defer [ ( "Repo", "a" ) ]) ]
                    |> paths
                    |> Expect.equal []
        ]


stylesheetTests : Test
stylesheetTests =
    let
        known : List ( String, String )
        known =
            [ ( "style.css", "style.0123abcd.css" ) ]

        homeLinking : String -> Route
        homeLinking path =
            Route.single "/" { title = "Home", head = [ Head.stylesheet path ], body = [] }

        diagnosticsFor : List ( String, String ) -> String -> List Diagnostic
        diagnosticsFor stylesheets path =
            requestWithStylesheets stylesheets [] []
                |> render [ homeLinking path ]
                |> .diagnostics

        unknown : String -> Maybe String -> Diagnostic
        unknown path hint =
            { severity = Error
            , title = "UNKNOWN STYLESHEET"
            , message = "This page links to the stylesheet `" ++ path ++ "`, which isn't a file in `static/`.\n\nFound while rendering `/` from the route `/`."
            , sourcePath = Nothing
            , span = Nothing
            , hint = hint
            }
    in
    describe "stylesheets"
        [ test "a page links the hashed copy of a stylesheet, under the base path" <|
            \_ ->
                requestWithStylesheets known [] []
                    |> render [ homeLinking "/style.css" ]
                    |> headAt "index.html"
                    |> Maybe.map (String.contains "<link rel=\"stylesheet\" href=\"/blog/style.0123abcd.css\">")
                    |> Expect.equal (Just True)
        , test "a full URL is rendered unchanged and never checked" <|
            \_ ->
                requestWithStylesheets [] [] []
                    |> render [ homeLinking "https://cdn.example/x.css" ]
                    |> Expect.all
                        [ .diagnostics >> Expect.equal []
                        , headAt "index.html" >> Maybe.map (String.contains "href=\"https://cdn.example/x.css\"") >> Expect.equal (Just True)
                        ]
        , test "a stylesheet that is not in static/ is unknown, and the closest one is suggested" <|
            \_ ->
                diagnosticsFor known "/styles.css"
                    |> Expect.equal [ unknown "/styles.css" (Just "Did you mean `/style.css`?") ]
        , test "a cache buster makes the path unknown" <|
            \_ ->
                diagnosticsFor known "/style.css?v=2"
                    |> Expect.equal [ unknown "/style.css?v=2" (Just "Did you mean `/style.css`?") ]
        , test "a stylesheet that is not close to any lists them all" <|
            \_ ->
                diagnosticsFor (( "print.css", "print.89abcdef.css" ) :: known) "/missing.css"
                    |> Expect.equal [ unknown "/missing.css" (Just "The stylesheets in `static/` are `/print.css` and `/style.css`.") ]
        , test "a site without stylesheets says where they go" <|
            \_ ->
                diagnosticsFor [] "/style.css"
                    |> Expect.equal [ unknown "/style.css" (Just "Stylesheets are `.css` files under `static/`, linked by their path from the site root.") ]
        , test "pages that share a layout report a missing stylesheet once" <|
            \_ ->
                requestWithStylesheets known [ "posts" ] [ post "a", post "b" ]
                    |> render
                        [ Route.eachItem "/posts/:slug/"
                            posts
                            (\_ -> { title = "Post", head = [ Head.stylesheet "/nope.css" ], body = [] })
                        ]
                    |> .diagnostics
                    |> List.map .title
                    |> Expect.equal [ "UNKNOWN STYLESHEET" ]
        ]
