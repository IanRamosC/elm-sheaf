module Site exposing (site)

{-| The documentation site: the landing page, the guide, the search page, the
showcase and the not-found page.
-}

import Docs.Guide as Guide
import Docs.Home as Home
import Docs.NotFound as NotFound
import Docs.Search as Search
import Docs.Showcase as Showcase
import Sheaf
import Sheaf.Collection as Collection exposing (Collection)
import Sheaf.Frontmatter as Frontmatter
import Sheaf.Route as Route


site : Sheaf.Site
site =
    Sheaf.site
        { metadata =
            { title = "Sheaf"
            , description = "A static site generator for blogs, with typed Elm templates and a build that checks the links between your pages."
            , author = { name = "Ian Ramos", email = Nothing }
            , language = "en"
            }
        , routes =
            [ Route.allItems "/" pages Home.view
            , Route.allItems "/search/" pages Search.view
            , Route.allItems "/showcase/" pages Showcase.view
            , Route.allItems "/guide/" guide Guide.index
            , Route.eachItemIn "/guide/:slug/" guide Guide.page
            , Route.notFound NotFound.view
            ]
        , feeds = []
        , components = []
        }



-- COLLECTIONS


type alias PageMeta =
    { title : String, description : String }


type alias GuideMeta =
    { title : String, section : Guide.Section, order : Int, description : String }


pages : Collection PageMeta
pages =
    Collection.named "pages"
        (Frontmatter.succeed PageMeta
            |> Frontmatter.required "title" Frontmatter.string
            |> Frontmatter.required "description" Frontmatter.string
        )
        |> Collection.orderedBy (\_ -> 0)


{-| The guide, in the order of its index: by section, and by `order` within a
section.
-}
guide : Collection GuideMeta
guide =
    Collection.named "guide"
        (Frontmatter.succeed GuideMeta
            |> Frontmatter.required "title" Frontmatter.string
            |> Frontmatter.required "section" Guide.section
            |> Frontmatter.required "order" Frontmatter.int
            |> Frontmatter.required "description" Frontmatter.string
        )
        |> Collection.orderedBy (\meta -> Guide.sectionRank meta.section * 100 + meta.order)
