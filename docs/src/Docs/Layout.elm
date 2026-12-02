module Docs.Layout exposing (Source(..), unsearched, view, withSidebar)

{-| The frame around every page: the skip link, the header with the site's
navigation, the main content and the footer.
-}

import Sheaf.Head as Head
import Sheaf.Html exposing (Attribute, Html, a, div, footer, header, li, main_, nav, p, text, ul)
import Sheaf.Html.Attributes exposing (attribute, class, href, id, siteHref)
import Sheaf.Route exposing (Page)
import Sheaf.Svg exposing (path, rect, svg)
import Sheaf.Svg.Attributes as SvgA


type alias Content =
    { title : String
    , description : String
    , head : List Head.Tag
    , source : Source
    , body : List Html
    }


{-| The file in the repository a page comes from, which its footer links: the
Markdown its text is written in, which the reader can also edit on GitHub, or
the template that writes a page with no Markdown of its own.
-}
type Source
    = Markdown String
    | Template String


{-| The version of Sheaf the footer says built the site. It is the version in
`cli/package.json`, and changes with it.
-}
sheafVersion : String
sheafVersion =
    "1.1.0-dev"


repository : String
repository =
    "https://github.com/IanRamosC/elm-sheaf"


{-| A page with this title, description, extra `<head>` tags and content.
The title is the whole `<title>`, so it should name the site too.
-}
view : Content -> Page
view content =
    frame content (main_ searched content.body)


{-| Like [`view`](#view), for a page the site's search leaves out, such as
the search page itself.
-}
unsearched : Content -> Page
unsearched content =
    frame content (main_ [ id "main" ] content.body)


{-| Like [`view`](#view), with a sidebar beside the content on wide screens
and above it on narrow ones.
-}
withSidebar : Html -> Content -> Page
withSidebar sidebar content =
    frame content
        (div [ class "with-sidebar" ]
            [ sidebar
            , main_ searched content.body
            ]
        )


{-| The main element of a page Pagefind indexes. Once one page has
`data-pagefind-body`, Pagefind indexes only the pages that have it, so the
not-found page and the redirect pages stay out of the results.
-}
searched : List Attribute
searched =
    [ id "main", attribute "data-pagefind-body" "" ]


frame : Content -> Html -> Page
frame content main =
    { title = content.title
    , head =
        Head.canonical
            :: Head.description content.description
            :: Head.openGraph
                { title = content.title
                , description = Just content.description
                , image = Just "/social-preview.png"
                , kind = Head.Website
                }
            :: Head.twitterCard Head.SummaryLargeImage
            :: Head.stylesheet "/style.css"
            :: Head.icon { path = "/favicon.svg", mediaType = "image/svg+xml" }
            :: content.head
    , body =
        [ a [ class "skip-link", href "#main" ] [ text "Skip to content" ]
        , siteHeader
        , main
        , siteFooter content.source
        ]
    }


siteFooter : Source -> Html
siteFooter source =
    let
        sourceLink : String -> Html
        sourceLink file =
            a [ href (repository ++ "/blob/main/" ++ file) ] [ text "Source of this page" ]

        links : List Html
        links =
            case source of
                Markdown file ->
                    [ sourceLink file
                    , a [ href (repository ++ "/edit/main/" ++ file) ] [ text "Edit this page on GitHub" ]
                    ]

                Template file ->
                    [ sourceLink file ]
    in
    footer [ class "site-footer" ]
        [ p [] (List.intersperse (text " · ") (text ("Built with Sheaf " ++ sheafVersion) :: links))
        , p []
            [ text "Sheaf is open source under the BSD 3-Clause "
            , a [ href (repository ++ "/blob/main/LICENSE") ] [ text "license" ]
            , text "."
            ]
        ]


siteHeader : Html
siteHeader =
    header [ class "site-header" ]
        [ a [ class "site-title", siteHref "/" ]
            [ svg [ SvgA.viewBox "0 0 64 64", SvgA.width "28", SvgA.height "28", attribute "aria-hidden" "true" ]
                [ rect [ SvgA.x "2", SvgA.y "2", SvgA.width "60", SvgA.height "60", SvgA.rx "14", SvgA.fill "#24599a" ] []
                , path
                    [ SvgA.d "M51 15.5 H28 A8 8 0 0 0 28 31.5 H36 A8 8 0 0 1 36 47.5 H13"
                    , SvgA.fill "none"
                    , SvgA.stroke "#fbfaf7"
                    , SvgA.strokeWidth "10"
                    ]
                    []
                ]
            , text "Sheaf"
            ]
        , nav [ attribute "aria-label" "Site" ]
            [ ul []
                [ li [] [ a [ siteHref "/guide/why/" ] [ text "Why Sheaf" ] ]
                , li [] [ a [ siteHref "/guide/" ] [ text "Guide" ] ]
                , li [] [ a [ siteHref "/search/" ] [ text "Search" ] ]
                , li [] [ a [ siteHref "/guide/api/" ] [ text "API" ] ]
                , li [] [ a [ siteHref "/showcase/" ] [ text "Showcase" ] ]
                , li [] [ a [ href repository ] [ text "GitHub" ] ]
                ]
            ]
        ]
