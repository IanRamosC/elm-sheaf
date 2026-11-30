module Docs.Showcase exposing (view)

{-| The showcase, written in `content/pages/showcase.md`: the sites built with
Sheaf.
-}

import Docs.Layout as Layout
import Sheaf.Document exposing (Document)
import Sheaf.Html exposing (h1, text)
import Sheaf.Route exposing (Page)


view : List (Document { meta | title : String, description : String }) -> Page
view documents =
    case List.filter (\document -> document.slug == "showcase") documents of
        showcase :: _ ->
            Layout.view
                { title = showcase.meta.title ++ " - Sheaf"
                , description = showcase.meta.description
                , head = []
                , source = Layout.Markdown "docs/content/pages/showcase.md"
                , body = h1 [] [ text showcase.meta.title ] :: showcase.body
                }

        [] ->
            Layout.view
                { title = "Showcase - Sheaf"
                , description = "Sites built with Sheaf."
                , head = []
                , source = Layout.Template "docs/src/Docs/Showcase.elm"
                , body = [ h1 [] [ text "Showcase" ] ]
                }
