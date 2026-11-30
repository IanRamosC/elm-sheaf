module Site exposing (site)

{-| A site searched with Pagefind: its posts are indexed, and its search page
links `static/search.js`, which starts Pagefind's UI.
-}

import Sheaf
import Sheaf.Collection as Collection exposing (Collection)
import Sheaf.Document exposing (Document)
import Sheaf.Frontmatter as Frontmatter
import Sheaf.Head as Head
import Sheaf.Html exposing (Html, a, div, h1, main_, p, text)
import Sheaf.Html.Attributes exposing (attribute, id, siteHref)
import Sheaf.Route as Route exposing (Page)


type alias PostMeta =
    { title : String }


posts : Collection PostMeta
posts =
    Collection.named "posts"
        (Frontmatter.succeed PostMeta
            |> Frontmatter.required "title" Frontmatter.string
        )


site : Sheaf.Site
site =
    Sheaf.site
        { metadata =
            { title = "Test site"
            , description = "A site for tests."
            , author = { name = "Ada", email = Nothing }
            , language = "en"
            }
        , routes =
            [ Route.eachItem "/posts/:slug/" posts post
            , Route.single "/search/" search
            , Route.notFound notFound
            ]
        , feeds = []
        , components = []
        }


{-| A post, whose main element Pagefind indexes.
-}
post : Document PostMeta -> Page
post document =
    { title = document.meta.title
    , head = []
    , body =
        [ main_ [ attribute "data-pagefind-body" "" ]
            (h1 [] [ text document.meta.title ] :: document.body)
        ]
    }


search : Page
search =
    { title = "Search"
    , head =
        [ Head.script
            { src = "/search.js"
            , loading = Head.Module
            , crossOrigin = Nothing
            , data = []
            }
        ]
    , body =
        [ main_ []
            [ h1 [] [ text "Search" ]
            , div [ id "search" ] [ fallback ]
            ]
        ]
    }


fallback : Html
fallback =
    p []
        [ text "Search runs in your browser once the index is built. Without it, "
        , a [ siteHref "/posts/frontmatter/" ] [ text "read the first post" ]
        , text "."
        ]


notFound : Page
notFound =
    { title = "Not found"
    , head = []
    , body = [ main_ [] [ h1 [] [ text "Not found" ] ] ]
    }
