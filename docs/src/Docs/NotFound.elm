module Docs.NotFound exposing (view)

{-| The page shown for an address that has none.
-}

import Docs.Layout as Layout
import Sheaf.Html exposing (a, h1, p, text)
import Sheaf.Html.Attributes exposing (siteHref)
import Sheaf.Route exposing (Page)


view : Page
view =
    Layout.unsearched
        { title = "Page not found - Sheaf"
        , description = "Nothing lives at this address."
        , head = []
        , source = Layout.Template "docs/src/Docs/NotFound.elm"
        , body =
            [ h1 [] [ text "Page not found" ]
            , p []
                [ text "Nothing lives at this address. Try the "
                , a [ siteHref "/" ] [ text "home page" ]
                , text " or the "
                , a [ siteHref "/guide/" ] [ text "guide" ]
                , text ". Looking for what a message from Sheaf means? The "
                , a [ siteHref "/guide/cli/" ] [ text "CLI reference" ]
                , text " lists every one."
                ]
            ]
        }
