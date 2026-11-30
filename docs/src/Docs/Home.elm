module Docs.Home exposing (view)

{-| The landing page, written in `content/pages/index.md`. Its description is
the tagline under the heading; the feature cards and the links after them are
written here.
-}

import Content.Guide
import Docs.Layout as Layout
import Sheaf
import Sheaf.Document exposing (Document)
import Sheaf.Html exposing (Html, a, h1, h2, h3, img, li, p, section, text, ul)
import Sheaf.Html.Attributes exposing (alt, attribute, class, height, id, siteHref, siteSrc, width)
import Sheaf.Ref exposing (Ref)
import Sheaf.Route exposing (Page)


view : List (Document { meta | title : String, description : String }) -> Page
view documents =
    case List.filter (\document -> document.slug == "index") documents of
        landing :: _ ->
            Layout.view
                { title = landing.meta.title
                , description = landing.meta.description
                , head = []
                , source = Layout.Markdown "docs/content/pages/index.md"
                , body =
                    h1 [] [ text "Sheaf" ]
                        :: p [ class "tagline" ] [ text landing.meta.description ]
                        :: landing.body
                        ++ [ screenshots
                           , features
                           , p [ class "call-to-action" ]
                                [ Sheaf.link Content.Guide.gettingStarted [ text "Get started" ]
                                , text " · "
                                , a [ siteHref "/guide/" ] [ text "Read the guide" ]
                                , text " · "
                                , Sheaf.link Content.Guide.performance [ text "See how fast it builds" ]
                                ]
                           ]
                }

        [] ->
            Layout.view
                { title = "Sheaf"
                , description = "A static site generator for blogs, with typed Elm templates and a build that checks the links between your pages."
                , head = []
                , source = Layout.Template "docs/src/Docs/Home.elm"
                , body = [ h1 [] [ text "Sheaf" ] ]
                }


{-| The starter's home page in the reader's colour scheme. The stylesheet
shows one screenshot and hides the other.
-}
screenshots : Html
screenshots =
    p [ class "screenshots" ]
        [ screenshot "light"
        , screenshot "dark"
        ]


screenshot : String -> Html
screenshot scheme =
    img
        [ class ("screenshot-" ++ scheme)
        , siteSrc ("/images/home-" ++ scheme ++ ".png")
        , alt "The home page of the starter blog that sheaf init creates"
        , width 1280
        , height 480
        ]
        []


features : Html
features =
    section [ attribute "aria-labelledby" "what-you-get" ]
        [ h2 [ id "what-you-get" ] [ text "What you get" ]
        , ul [ class "features" ]
            [ feature "Typed frontmatter"
                "A misspelled or missing field stops the build, at its line."
                Content.Guide.content
            , feature "Checked links"
                "Links between your pages are checked, in Markdown and in templates."
                Content.Guide.content
            , feature "No JavaScript added"
                "Sheaf adds no JavaScript to your pages; you can link your own script files."
                Content.Guide.templates
            , feature "Images handled"
                "Markdown images become a picture with WebP and several widths."
                Content.Guide.staticFilesAndImages
            , feature "Feeds and sitemap built in"
                "RSS and Atom, feeds per tag, a sitemap and a 404 page."
                Content.Guide.templates
            , feature "A starter that's yours"
                "The layouts are copied into your site, ready to edit."
                Content.Guide.gettingStarted
            ]
        ]


feature : String -> String -> Ref -> Html
feature title description more =
    li []
        [ h3 [] [ Sheaf.link more [ text title ] ]
        , p [] [ text description ]
        ]
