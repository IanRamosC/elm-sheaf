module Docs.Search exposing (view)

{-| The search page, written in `content/pages/search.md`. It links
`static/search.js`, which starts Pagefind's search box in place of the
message for readers without JavaScript.
-}

import Docs.Layout as Layout
import Sheaf.Document exposing (Document)
import Sheaf.Head as Head
import Sheaf.Html exposing (Html, a, div, h1, p, text)
import Sheaf.Html.Attributes exposing (class, id, siteHref)
import Sheaf.Route exposing (Page)


view : List (Document { meta | title : String, description : String }) -> Page
view documents =
    let
        ( title, description, intro ) =
            case List.filter (\document -> document.slug == "search") documents of
                page :: _ ->
                    ( page.meta.title, page.meta.description, page.body )

                [] ->
                    ( "Search", "Search the Sheaf guide.", [] )
    in
    Layout.unsearched
        { title = title ++ " - Sheaf"
        , description = description
        , head =
            [ Head.script
                { src = "/search.js"
                , loading = Head.Module
                , crossOrigin = Nothing
                , data = []
                }
            ]
        , body =
            h1 [] [ text title ]
                :: intro
                ++ [ div [ id "search", class "search" ] [ withoutJavaScript ] ]
        }


{-| What the page shows until the search box starts, and in its place when
JavaScript is off.
-}
withoutJavaScript : Html
withoutJavaScript =
    p []
        [ text "Search runs in your browser with JavaScript. Without it, the "
        , a [ siteHref "/guide/" ] [ text "guide's index" ]
        , text " lists every page with what it covers."
        ]
