module Sheaf.Internal.Check exposing
    ( Location(..), urlOf, UncheckedPage, Build, check, CheckedPage
    , BrokenLink, LinkProblem(..), GroupLinkProblem(..), linkDiagnostic
    , brokenLinkDiagnostics
    , Repeated, groupByRoute, renderingSubject
    )

{-| Checking the pages routes made, before they are written: their HTML, the
paths in their heads and their links to documents.

A broken link is reported once for all the pages of a route that have it,
since a layout they share usually made it.

@docs Location, urlOf, UncheckedPage, Build, check, CheckedPage
@docs BrokenLink, LinkProblem, GroupLinkProblem, linkDiagnostic
@docs brokenLinkDiagnostics
@docs Repeated, groupByRoute, renderingSubject

-}

import Dict exposing (Dict)
import Sheaf.Html exposing (Html)
import Sheaf.Internal.Head as Head exposing (FeedFormat(..))
import Sheaf.Internal.Hint as Hint
import Sheaf.Internal.Html as Html exposing (GroupLink, HtmlProblem(..), Url(..))
import Sheaf.Internal.Path as Path
import Sheaf.Internal.Pattern as Pattern
import Sheaf.Internal.Protocol as Protocol exposing (Diagnostic, Severity(..))
import Sheaf.Internal.Site exposing (Page)
import Sheaf.Ref as Ref exposing (Ref)
import Time



-- PAGES


{-| Where a page is served. The 404 page is served in place of any missing
page, so it has no URL of its own.
-}
type Location
    = At String
    | InPlaceOfMissingPages


{-| The URL a page is written at, and named by in messages.
-}
urlOf : Location -> String
urlOf location =
    case location of
        At url ->
            url

        InPlaceOfMissingPages ->
            "/404.html"


{-| A page a route made, before its links are resolved and it is checked.

`route` is the route's place in the site's list, because two routes can have
the same pattern. An item's page was last modified when its document was
updated, which the sitemap tells search engines.

-}
type alias UncheckedPage =
    { route : Int
    , routeName : String
    , location : Location
    , page : Page
    , lastModified : Maybe Time.Posix
    }


{-| A page with the problems found in it. Its broken links are reported
together with the same ones on other pages of its route, since they usually
come from a layout they share. Its body's links are kept for checking those
that stay in the site, once every page is known.
-}
type alias CheckedPage =
    { unchecked : UncheckedPage
    , head : List Html
    , links : Html.Links
    , brokenLinks : List BrokenLink
    , problems : List Diagnostic
    }


{-| What checking a page needs from the build: where the site is, and what is
wrong with a link to a document or a group, if anything, the site paths of
the feeds it writes in a format and the paths of its feeds as written, with
`:group` in a feed for each group, those of its feeds for each group alone,
the slug of a group value as written in frontmatter, and the hashed path of
each stylesheet and script of the site by its path.
-}
type alias Build =
    { origin : String
    , basePath : String
    , linkProblem : Ref -> Maybe LinkProblem
    , groupLinkProblem : GroupLink -> Maybe GroupLinkProblem
    , feedPaths : FeedFormat -> List String
    , feedPatterns : FeedFormat -> List String
    , groupedFeedPatterns : FeedFormat -> List String
    , groupSlug : String -> Maybe String
    , stylesheets : Dict String String
    , scripts : Dict String String
    }


{-| Find a page's problems, and render its head.

The page comes back with its links to a group's feeds resolved to the
feeds' paths, so that what reads its head later sees only paths.

-}
check : Build -> UncheckedPage -> CheckedPage
check build unchecked =
    let
        ( resolvedHead, brokenGroupFeeds ) =
            resolveGroupFeeds build unchecked.page.head

        given : Page
        given =
            unchecked.page

        page : Page
        page =
            { given | head = resolvedHead }

        links : Html.Links
        links =
            Html.links page.body

        subject : String
        subject =
            "While rendering `" ++ urlOf unchecked.location ++ "` from the route `" ++ unchecked.routeName ++ "`,"

        ownUrl : Maybe String
        ownUrl =
            case unchecked.location of
                At url ->
                    Just url

                InPlaceOfMissingPages ->
                    Nothing

        head : List Html
        head =
            Html.node "title" [] [ Html.text page.title ]
                :: List.concatMap (Head.toHtml { origin = build.origin, basePath = build.basePath, stylesheets = build.stylesheets, scripts = build.scripts, url = ownUrl }) page.head
    in
    { unchecked = { unchecked | page = page }
    , head = head
    , links = links
    , brokenLinks =
        (links.deferred
            |> List.filterMap
                (\target ->
                    case target of
                        DocumentUrl ref ->
                            Maybe.map (BrokenDocumentLink ref) (build.linkProblem ref)

                        GroupUrl link ->
                            Maybe.map (BrokenGroupLink link) (build.groupLinkProblem link)

                        SitePath _ ->
                            Nothing

                        MarkdownUrl _ ->
                            Nothing
                )
        )
            ++ brokenGroupFeeds
            ++ List.filterMap (unknownFeed build) page.head
            ++ List.filterMap (unknownStylesheet build.stylesheets) page.head
            ++ List.filterMap (unknownScript build.scripts) page.head

    -- Checked before resolving, which would hide a bad site path.
    , problems =
        List.map (invalidHtml subject) (List.concatMap Html.problems (head ++ page.body))
            ++ List.map (invalidHeadPath subject) (List.concatMap Head.problems given.head)
            ++ List.map (badScriptAttribute subject) (List.concatMap Head.scriptProblems page.head)
    }



-- LINKS


{-| A link of a template with nowhere to point, and why. A head tag can also
link to a feed the site does not write, given the paths of the feeds it does,
or to a stylesheet or script that is not in `static/`, given the paths of
those that are.
-}
type BrokenLink
    = BrokenDocumentLink Ref LinkProblem
    | BrokenGroupLink GroupLink GroupLinkProblem
    | UnknownFeed FeedFormat String (List String)
    | UnknownGroupFeed FeedFormat String (List String)
    | BrokenGroupFeed FeedFormat GroupLink GroupLinkProblem
    | UnknownStylesheet String (List String)
    | UnknownScript String (List String)


{-| The hint names the feeds as written, so that a feed for each of many
groups is named once.
-}
unknownFeed : { a | feedPaths : FeedFormat -> List String, feedPatterns : FeedFormat -> List String } -> Head.Tag -> Maybe BrokenLink
unknownFeed { feedPaths, feedPatterns } tag =
    Head.siteFeed tag
        |> Maybe.andThen
            (\( format, path ) ->
                if isFeedPath (feedPaths format) path then
                    Nothing

                else
                    Just (UnknownFeed format path (feedPatterns format))
            )


{-| Feeds are written at their path without the leading slash, so that is how
paths are compared.
-}
isFeedPath : List String -> String -> Bool
isFeedPath feedPaths path =
    List.member (Path.dropLeadingSlash path) (List.map Path.dropLeadingSlash feedPaths)


{-| A head with each link to a group's feed made a link to the feed's path,
and the links that have no feed to point to. Those are left out: the page is
not written, since they are reported.
-}
resolveGroupFeeds : Build -> List Head.Tag -> ( List Head.Tag, List BrokenLink )
resolveGroupFeeds build tags =
    List.foldr
        (\tag ( kept, broken ) ->
            case tag of
                Head.GroupFeed format feed value ->
                    if not (List.isEmpty (Head.problems tag)) then
                        -- A pattern that isn't a path is reported as such.
                        ( kept, broken )

                    else
                        case groupFeedPath build format feed.pattern value of
                            Ok path ->
                                ( Head.AlternateFeed format { title = feed.title, path = path } :: kept, broken )

                            Err link ->
                                ( kept, link :: broken )

                _ ->
                    ( tag :: kept, broken )
        )
        ( [], [] )
        tags


{-| The pattern is checked before the value is filled in, so that a pattern
without `:group`, such as the site's own `/feed.xml`, can't pass for a
group's feed.
-}
groupFeedPath : Build -> FeedFormat -> String -> String -> Result BrokenLink String
groupFeedPath build format pattern value =
    if List.member pattern (build.groupedFeedPatterns format) then
        case build.groupSlug value of
            Just slug ->
                let
                    path : String
                    path =
                        Pattern.fill Pattern.Group slug pattern
                in
                if isFeedPath (build.feedPaths format) path then
                    Ok path

                else
                    Err (BrokenGroupFeed format { pattern = pattern, value = value } EmptyGroup)

            Nothing ->
                Err (BrokenGroupFeed format { pattern = pattern, value = value } ValueWithoutSlug)

    else
        Err (UnknownGroupFeed format pattern (build.groupedFeedPatterns format))


{-| Stylesheets are found by their path without the leading slash, as they are
named on disk: the path is not decoded and a query string is part of it.
-}
unknownStylesheet : Dict String String -> Head.Tag -> Maybe BrokenLink
unknownStylesheet stylesheets tag =
    Head.siteStylesheet tag
        |> Maybe.andThen
            (\path ->
                if Dict.member (Path.dropLeadingSlash path) stylesheets then
                    Nothing

                else
                    Just (UnknownStylesheet path (List.map (\name -> "/" ++ name) (Dict.keys stylesheets)))
            )


{-| Scripts are found as stylesheets are.
-}
unknownScript : Dict String String -> Head.Tag -> Maybe BrokenLink
unknownScript scripts tag =
    Head.siteScript tag
        |> Maybe.andThen
            (\path ->
                if Dict.member (Path.dropLeadingSlash path) scripts then
                    Nothing

                else
                    Just (UnknownScript path (List.map (\name -> "/" ++ name) (Dict.keys scripts)))
            )


{-| Why a link to a group has nowhere to point. `NoGroupedRoute` has the
patterns of the site's `groupedBy` routes, to suggest one.
-}
type GroupLinkProblem
    = NoGroupedRoute (List String)
    | ValueWithoutSlug
    | EmptyGroup


{-| Why a link to a document has nowhere to point.
-}
type LinkProblem
    = ToDraft
    | ToCollectionWithoutPages String
    | ToNothing


{-| A diagnostic for a link, given where it was written: the start of its
message, and the source path and span when it was written in Markdown.
-}
linkDiagnostic : { subject : String, sourcePath : Maybe String, span : Maybe Protocol.Span } -> Ref -> LinkProblem -> Diagnostic
linkDiagnostic origin ref problem =
    let
        target : String
        target =
            origin.subject ++ " `" ++ Ref.id ref ++ "`"

        located : String -> String -> Maybe String -> Diagnostic
        located title message hint =
            { severity = Error
            , title = title
            , message = message
            , sourcePath = origin.sourcePath
            , span = origin.span
            , hint = hint
            }
    in
    case problem of
        ToDraft ->
            located "LINK TO DRAFT"
                (target ++ ", which is not published in this build because it is a draft or dated in the future.")
                (Just "Publish it, or remove the link. Drafts and future-dated documents are only built by `sheaf dev` and `sheaf build --drafts`.")

        ToCollectionWithoutPages collection ->
            located "NO PAGE FOR LINK"
                (target ++ ", but no route gives the documents of `" ++ collection ++ "` a page.")
                (Just ("Add a `Route.eachItem` route for the `" ++ collection ++ "` collection."))

        ToNothing ->
            located "BROKEN LINK" (target ++ ", but there is no such document.") Nothing


{-| The broken links of the pages, one diagnostic for each link problem,
reference and route, in the order they are first found.
-}
brokenLinkDiagnostics : List CheckedPage -> List Diagnostic
brokenLinkDiagnostics pages =
    List.map brokenLinkDiagnostic (groupByRoute (List.map (\page -> ( page.unchecked, page.brokenLinks )) pages))


{-| The same problem on the pages of one route. A page has it once or more,
and is counted once: its URL is the last one counted.
-}
type alias Repeated problem =
    { route : Int
    , routeName : String
    , problem : problem
    , firstUrl : String
    , lastUrl : String
    , pages : Int
    }


type alias RepeatedLink =
    Repeated BrokenLink


{-| Each problem of the pages, once for each route that has it, in the order
they are first found.
-}
groupByRoute : List ( UncheckedPage, List problem ) -> List (Repeated problem)
groupByRoute pages =
    List.foldl
        (\( unchecked, found ) grouped -> List.foldl (addRepeated unchecked) grouped found)
        []
        pages


addRepeated : UncheckedPage -> problem -> List (Repeated problem) -> List (Repeated problem)
addRepeated page problem found =
    let
        isSame : Repeated problem -> Bool
        isSame repeated =
            repeated.route == page.route && repeated.problem == problem

        url : String
        url =
            urlOf page.location
    in
    if List.any isSame found then
        List.map
            (\repeated ->
                if isSame repeated && repeated.lastUrl /= url then
                    { repeated | lastUrl = url, pages = repeated.pages + 1 }

                else
                    repeated
            )
            found

    else
        found ++ [ { route = page.route, routeName = page.routeName, problem = problem, firstUrl = url, lastUrl = url, pages = 1 } ]


{-| How a message about a template starts: the page, or how many pages of
its route, it was found while rendering.
-}
renderingSubject : Repeated problem -> String
renderingSubject repeated =
    if repeated.pages == 1 then
        "While rendering `" ++ repeated.firstUrl ++ "` from the route `" ++ repeated.routeName ++ "`,"

    else
        "While rendering "
            ++ String.fromInt repeated.pages
            ++ " pages from the route `"
            ++ repeated.routeName
            ++ "` (the first is `"
            ++ repeated.firstUrl
            ++ "`),"


{-| The diagnostic of a broken link, naming its page, or how many pages of its
route have it.
-}
brokenLinkDiagnostic : RepeatedLink -> Diagnostic
brokenLinkDiagnostic repeated =
    let
        subject : String
        subject =
            renderingSubject repeated
    in
    case repeated.problem of
        BrokenDocumentLink ref problem ->
            linkDiagnostic
                { subject = subject ++ " a `Sheaf.link` points to"
                , sourcePath = Nothing
                , span = Nothing
                }
                ref
                problem

        BrokenGroupLink link problem ->
            groupLinkDiagnostic (subject ++ " a `Sheaf.groupLink` points to") link problem

        UnknownFeed format path declared ->
            unknownFeedDiagnostic repeated format path declared

        UnknownGroupFeed format pattern declared ->
            unknownGroupFeedDiagnostic repeated format pattern declared

        BrokenGroupFeed format link problem ->
            groupLinkDiagnostic (subject ++ " a `" ++ groupFeedFunction format ++ "` links to the feed of") link problem

        UnknownStylesheet path known ->
            unknownStylesheetDiagnostic repeated path known

        UnknownScript path known ->
            unknownScriptDiagnostic repeated path known


{-| The message starts with what the head tag did, and then where it was.
-}
unknownFeedDiagnostic : RepeatedLink -> FeedFormat -> String -> List String -> Diagnostic
unknownFeedDiagnostic repeated format path declared =
    let
        name : String
        name =
            feedFormatName format
    in
    { severity = Error
    , title = "UNKNOWN FEED"
    , message = linksTo repeated ++ " the " ++ name ++ " feed `" ++ path ++ "`, but the site has no " ++ name ++ " feed at that path.\n\n" ++ foundWhile repeated
    , sourcePath = Nothing
    , span = Nothing
    , hint = Just (declaredHint name declared)
    }


unknownGroupFeedDiagnostic : RepeatedLink -> FeedFormat -> String -> List String -> Diagnostic
unknownGroupFeedDiagnostic repeated format pattern declared =
    let
        name : String
        name =
            feedFormatName format
    in
    { severity = Error
    , title = "UNKNOWN FEED"
    , message =
        linksFrom repeated
            ++ ", with `"
            ++ groupFeedFunction format
            ++ "`, to the feeds of `"
            ++ pattern
            ++ "`, but no `Feed.groupedBy` has that "
            ++ name
            ++ " pattern.\n\n"
            ++ foundWhile repeated
    , sourcePath = Nothing
    , span = Nothing
    , hint =
        case declared of
            [] ->
                Just "The site has no feed for each group."

            _ ->
                Just ("The " ++ name ++ " patterns of `Feed.groupedBy` feeds are " ++ codeList declared ++ ".")
    }


groupFeedFunction : FeedFormat -> String
groupFeedFunction format =
    case format of
        Rss ->
            "Head.groupRssFeed"

        Atom ->
            "Head.groupAtomFeed"


unknownStylesheetDiagnostic : RepeatedLink -> String -> List String -> Diagnostic
unknownStylesheetDiagnostic repeated path known =
    { severity = Error
    , title = "UNKNOWN STYLESHEET"
    , message = linksTo repeated ++ " the stylesheet `" ++ path ++ "`, which isn't a file in `static/`.\n\n" ++ foundWhile repeated
    , sourcePath = Nothing
    , span = Nothing
    , hint =
        Hint.didYouMean (\names -> "The stylesheets in `static/` are " ++ names ++ ".") known path
            |> Maybe.withDefault "Stylesheets are `.css` files under `static/`, linked by their path from the site root."
            |> Just
    }


unknownScriptDiagnostic : RepeatedLink -> String -> List String -> Diagnostic
unknownScriptDiagnostic repeated path known =
    { severity = Error
    , title = "UNKNOWN SCRIPT"
    , message = linksTo repeated ++ " the script `" ++ path ++ "`, which isn't a `.js` or `.mjs` file in `static/`.\n\n" ++ foundWhile repeated
    , sourcePath = Nothing
    , span = Nothing
    , hint =
        Hint.didYouMean (\names -> "The scripts in `static/` are " ++ names ++ ".") known path
            |> Maybe.withDefault "Scripts are `.js` and `.mjs` files under `static/`, linked by their path from the site root."
            |> Just
    }


{-| How a message starts: what the page or pages of a route linked to.
-}
linksTo : RepeatedLink -> String
linksTo repeated =
    linksFrom repeated ++ " to"


{-| How a message starts when the function that made the link comes next.
-}
linksFrom : RepeatedLink -> String
linksFrom repeated =
    if repeated.pages == 1 then
        "This page links"

    else
        "These " ++ String.fromInt repeated.pages ++ " pages link"


{-| How a message ends: where the link was found.
-}
foundWhile : RepeatedLink -> String
foundWhile repeated =
    if repeated.pages == 1 then
        "Found while rendering `" ++ repeated.firstUrl ++ "` from the route `" ++ repeated.routeName ++ "`."

    else
        "Found while rendering the pages of the route `" ++ repeated.routeName ++ "`, the first of which is `" ++ repeated.firstUrl ++ "`."


declaredHint : String -> List String -> String
declaredHint name paths =
    case paths of
        [] ->
            "The site declares no " ++ name ++ " feed. Add a `Feed` to the site's `feeds`, or remove the tag."

        _ ->
            "The " ++ name ++ " feeds of the site are " ++ codeList paths ++ "."


codeList : List String -> String
codeList items =
    String.join ", " (List.map (\item -> "`" ++ item ++ "`") items)


feedFormatName : FeedFormat -> String
feedFormatName format =
    case format of
        Rss ->
            "RSS"

        Atom ->
            "Atom"


groupLinkDiagnostic : String -> GroupLink -> GroupLinkProblem -> Diagnostic
groupLinkDiagnostic subject link problem =
    let
        target : String
        target =
            subject ++ " the group `" ++ link.value ++ "` of `" ++ link.pattern ++ "`"

        diagnostic : String -> String -> Maybe String -> Diagnostic
        diagnostic title message hint =
            { severity = Error
            , title = title
            , message = message
            , sourcePath = Nothing
            , span = Nothing
            , hint = hint
            }
    in
    case problem of
        NoGroupedRoute patterns ->
            diagnostic "NO PAGE FOR LINK"
                (target ++ ", but no `Route.groupedBy` route has that pattern.")
                (Hint.didYouMean (\names -> "The `Route.groupedBy` patterns are " ++ names ++ ".") patterns link.pattern
                    |> Maybe.withDefault "Add a `Route.groupedBy` route with this pattern."
                    |> Just
                )

        ValueWithoutSlug ->
            diagnostic "MISSING SLUG"
                (target ++ ", but `" ++ link.value ++ "` has no slug.")
                (Just "Group values must come from frontmatter as written; Sheaf computes their slugs before Elm runs.")

        EmptyGroup ->
            diagnostic "LINK TO EMPTY GROUP"
                (target ++ ", but no published document is in it.")
                (Just "Publish a document with this value, or remove the link. Drafts and future-dated documents are only built by `sheaf dev` and `sheaf build --drafts`.")



-- HTML


invalidHtml : String -> HtmlProblem -> Diagnostic
invalidHtml subject problem =
    let
        diagnostic : String -> Maybe String -> Diagnostic
        diagnostic message hint =
            { severity = Error
            , title = "INVALID HTML"
            , message = subject ++ " the template " ++ message
            , sourcePath = Nothing
            , span = Nothing
            , hint = hint
            }
    in
    case problem of
        InvalidTagName tag ->
            diagnostic ("made an element named `" ++ tag ++ "`, which is not a valid tag name.") Nothing

        InvalidAttributeName { tag, name } ->
            diagnostic ("gave a `<" ++ tag ++ ">` element an attribute named `" ++ name ++ "`, which is not a valid attribute name.") Nothing

        RawTextElement tag ->
            diagnostic ("made a `<" ++ tag ++ ">` element, whose content cannot be escaped.")
                (Just "Put styles and scripts in files under `static/` and link to them instead.")

        InvalidSitePath { tag, name, path } ->
            diagnostic ("gave a `<" ++ tag ++ ">` element the site path `" ++ path ++ "` for its `" ++ name ++ "`, but a site path starts with a single `/`.")
                (Just "Write a site path from the root of the site, such as `/archive/`. The base path is added for you. For a URL on another host, use `href` or `src`.")


invalidHeadPath : String -> Head.PathProblem -> Diagnostic
invalidHeadPath subject { function, path } =
    { severity = Error
    , title = "INVALID HTML"
    , message =
        subject
            ++ " the template gave `"
            ++ function
            ++ "` the path `"
            ++ path
            ++ "`, but a path in the head is either a site path, which starts with a single `/`, or a full `http://` or `https://` URL."
    , sourcePath = Nothing
    , span = Nothing
    , hint = Just "Write a site path from the root of the site, such as `/style.css`. The base path is added for you."
    }


badScriptAttribute : String -> Head.ScriptProblem -> Diagnostic
badScriptAttribute subject problem =
    let
        diagnostic : String -> String -> Diagnostic
        diagnostic message hint =
            { severity = Error
            , title = "BAD SCRIPT ATTRIBUTE"
            , message = subject ++ " the template gave `Head.script` " ++ message
            , sourcePath = Nothing
            , span = Nothing
            , hint = Just hint
            }
    in
    case problem of
        Head.InvalidDataName { src, name } ->
            if String.isEmpty name then
                diagnostic ("for `" ++ src ++ "` an empty data attribute name.") dataNameHint

            else if String.startsWith "data-" name then
                diagnostic ("for `" ++ src ++ "` the data attribute name `" ++ name ++ "`, which starts with `data-`, the prefix Sheaf adds.") dataNameHint

            else
                diagnostic ("for `" ++ src ++ "` the data attribute name `" ++ name ++ "`, which isn't lowercase ASCII letters, digits and hyphens starting with a letter.") dataNameHint

        Head.RepeatedDataName { src, name } ->
            diagnostic ("for `" ++ src ++ "` the data attribute `" ++ name ++ "` more than once.") "Give each data attribute once."

        Head.ModuleAsClassicScript { src, loading } ->
            diagnostic
                ("the module `"
                    ++ src
                    ++ "` with `Head."
                    ++ loadingName loading
                    ++ "`, but a `.mjs` file is a JavaScript module, which fails to load as a classic script."
                )
                "Load it with `loading = Head.Module`."


dataNameHint : String
dataNameHint =
    "A data attribute's name is lowercase ASCII letters, digits and hyphens, starting with a letter, and is given without `data-`: `( \"repo\", \"me/blog\" )` renders `data-repo=\"me/blog\"`."


loadingName : Head.Loading -> String
loadingName loading =
    case loading of
        Head.Defer ->
            "Defer"

        Head.Async ->
            "Async"

        Head.Module ->
            "Module"
