module Sheaf.Internal.LocalLinks exposing (Site, check)

{-| Checking every link of the written pages that stays in the site: that a
file is written at its path, and that the page it points into has an element
with its fragment's id.

A link written in Markdown is reported once, where it is written, whichever
pages show it. A link of a template is reported once for all the pages of its
route that have it, as `Sheaf.Internal.Check` reports a broken `Sheaf.link`.

@docs Site, check

-}

import Dict exposing (Dict)
import Set exposing (Set)
import Sheaf.Internal.Check as Check exposing (CheckedPage, Location(..), Repeated)
import Sheaf.Internal.Head as Head
import Sheaf.Internal.Hint as Hint
import Sheaf.Internal.Html as Html exposing (MarkdownLink, Url(..))
import Sheaf.Internal.Path as Path
import Sheaf.Internal.Protocol exposing (Diagnostic, Severity(..))
import Sheaf.Internal.Results as Results


{-| What the build writes. `files` has every written path, without a leading
slash: pages, redirects, feeds, the sitemap and the host's own files. `ids`
has the ids of each page Sheaf renders, by its path, and `scripted` the paths
of the pages whose head links a script, which may make more. `recovered` has
the paths of the pages of documents whose Markdown lost a node to a problem
already reported, which may have held an id. `unchecked` has the site paths
whose links are not checked, without the base path.
-}
type alias Site =
    { basePath : String
    , files : Set String
    , ids : Dict String (Set String)
    , scripted : Set String
    , recovered : Set String
    , unchecked : List String
    }


{-| What is wrong with a link, given as it is written on the page, resolved
against the page's URL.
-}
type Problem
    = NoTarget { href : String, repeatsBasePath : Bool }
    | LeavesSite String
    | NoFragment { href : String, fragment : String, ids : List String }


{-| A diagnostic for each local link of the pages that points at no file, or
into a page without its fragment's id.
-}
check : Site -> List CheckedPage -> List Diagnostic
check site pages =
    let
        basePath : String
        basePath =
            Path.dropTrailingSlash site.basePath ++ "/"

        pageUrls : List String
        pageUrls =
            List.filterMap
                (\page ->
                    case page.unchecked.location of
                        At url ->
                            Just (Path.join basePath url)

                        InPlaceOfMissingPages ->
                            Nothing
                )
                pages

        found : List ( CheckedPage, { markdown : List ( MarkdownLink, Problem ), template : List Problem } )
        found =
            List.map (\page -> ( page, problemsOf { site | basePath = basePath } page )) pages
    in
    Results.unique
        (List.concatMap (\( _, { markdown } ) -> List.map (markdownDiagnostic basePath pageUrls) markdown) found)
        ++ List.map (templateDiagnostic basePath pageUrls)
            (Check.groupByRoute (List.map (\( page, { template } ) -> ( page.unchecked, template )) found))


problemsOf : Site -> CheckedPage -> { markdown : List ( MarkdownLink, Problem ), template : List Problem }
problemsOf site { unchecked } =
    let
        urls : List Url
        urls =
            List.concatMap Html.urls unchecked.page.body

        problemOf : String -> Maybe Problem
        problemOf =
            linkProblem site unchecked.location

        sitePaths : List String
        sitePaths =
            List.filterMap
                (\url ->
                    case url of
                        SitePath path ->
                            sitePath site path

                        _ ->
                            Nothing
                )
                urls
    in
    { markdown =
        List.filterMap
            (\url ->
                case url of
                    MarkdownUrl link ->
                        Maybe.map (Tuple.pair link) (problemOf link.href)

                    _ ->
                        Nothing
            )
            urls
    , template =
        List.filterMap problemOf
            (sitePaths
                ++ List.concatMap Html.writtenUrls unchecked.page.body
                ++ List.concatMap (headPaths site) unchecked.page.head
            )
    }


{-| A site path with the base path, as it is written on the page. One that is
not valid is reported as invalid HTML, and its page is not written.
-}
sitePath : Site -> String -> Maybe String
sitePath site path =
    if Path.isSitePath path then
        Just (Path.join site.basePath path)

    else
        Nothing


{-| The paths of a head tag that no other check judges: a stylesheet, a script
or a feed of the site that isn't written is already reported, by its kind.
-}
headPaths : Site -> Head.Tag -> List String
headPaths site tag =
    case tag of
        Head.Icon { path } ->
            List.filterMap (sitePath site) [ path ]

        Head.Description _ ->
            []

        Head.Canonical ->
            []

        Head.OpenGraph _ ->
            []

        Head.TwitterCard _ ->
            []

        Head.Stylesheet _ ->
            []

        Head.AlternateFeed _ _ ->
            []

        Head.Meta _ ->
            []

        Head.Script _ ->
            []


{-| What is wrong with a link on the page at `location`, if it stays in the
site. The 404 page is served at any missing URL, so a relative link on it
points somewhere different each time, and is not checked.
-}
linkProblem : Site -> Location -> String -> Maybe Problem
linkProblem site location href =
    if Path.hasScheme href || String.startsWith "//" href then
        Nothing

    else
        case location of
            At url ->
                targetProblem site (Path.resolve (Path.join site.basePath url) href)

            InPlaceOfMissingPages ->
                if Path.isSitePath href then
                    targetProblem site (Path.resolve "/" href)

                else
                    Nothing


targetProblem : Site -> String -> Maybe Problem
targetProblem site href =
    let
        ( beforeFragment, fragment ) =
            case String.indexes "#" href of
                at :: _ ->
                    ( String.left at href, Just (String.dropLeft (at + 1) href) )

                [] ->
                    ( href, Nothing )

        path : String
        path =
            String.split "?" beforeFragment
                |> List.head
                |> Maybe.withDefault beforeFragment

        decoded : String
        decoded =
            Maybe.withDefault path (Path.percentDecode path)
    in
    case inSite site.basePath decoded of
        Nothing ->
            Just (LeavesSite href)

        Just relative ->
            if List.any (\prefix -> String.startsWith prefix ("/" ++ relative)) site.unchecked then
                Nothing

            else
                case writtenFile site.files relative of
                    Nothing ->
                        Just
                            (NoTarget
                                { href = href
                                , repeatsBasePath = site.basePath /= "/" && String.startsWith (Path.dropLeadingSlash site.basePath) relative
                                }
                            )

                    Just file ->
                        Maybe.andThen (fragmentProblem site file href) fragment


{-| The path from the base path, without a leading slash, of a decoded path
in the site. The base path without its trailing slash is the home page.
-}
inSite : String -> String -> Maybe String
inSite basePath path =
    if String.startsWith basePath path then
        Just (String.dropLeft (String.length basePath) path)

    else if path == Path.dropTrailingSlash basePath then
        Just ""

    else
        Nothing


{-| The file a path is served from: the file itself, or the `index.html` of
the folder. Paths are compared with their case, as Linux hosts serve them.
-}
writtenFile : Set String -> String -> Maybe String
writtenFile files relative =
    let
        candidates : List String
        candidates =
            if relative == "" || String.endsWith "/" relative then
                [ relative ++ "index.html" ]

            else
                [ relative, relative ++ "/index.html" ]
    in
    List.head (List.filter (\candidate -> Set.member candidate files) candidates)


{-| A fragment is checked only on a page Sheaf renders without a script, from
Markdown it was given whole, since it knows every id there. A browser handles `#` and `#top` itself, and
matches an id as written or else decoded.
-}
fragmentProblem : Site -> String -> String -> String -> Maybe Problem
fragmentProblem site file href fragment =
    let
        decoded : Maybe String
        decoded =
            Path.percentDecode fragment
    in
    if fragment == "" || String.toLower (Maybe.withDefault fragment decoded) == "top" || Set.member file site.scripted || Set.member file site.recovered then
        Nothing

    else
        Dict.get file site.ids
            |> Maybe.andThen
                (\ids ->
                    if Set.member fragment ids || Maybe.map (\id -> Set.member id ids) decoded == Just True then
                        Nothing

                    else
                        Just (NoFragment { href = href, fragment = fragment, ids = Set.toList ids })
                )



-- DIAGNOSTICS


markdownDiagnostic : String -> List String -> ( MarkdownLink, Problem ) -> Diagnostic
markdownDiagnostic basePath pageUrls ( link, problem ) =
    let
        diagnostic : String -> String -> Maybe String -> Diagnostic
        diagnostic title message hint =
            { severity = Error
            , title = title
            , message = message
            , sourcePath = Just link.sourcePath
            , span = Just link.span
            , hint = hint
            }
    in
    case problem of
        NoTarget target ->
            diagnostic "BROKEN LINK"
                ("This document links to `" ++ target.href ++ "`, but the site has no page or file there.")
                (if target.repeatsBasePath then
                    Just ("Paths in Markdown start at the site root; leave out the base path `" ++ basePath ++ "`.")

                 else
                    Hint.closest pageUrls (pathOf target.href)
                )

        LeavesSite _ ->
            diagnostic "BROKEN LINK" (leavesSite basePath) (Just leavesSiteHint)

        NoFragment target ->
            diagnostic "MISSING FRAGMENT" ("This document links to `" ++ target.href ++ "`, " ++ noElement target.fragment) (Hint.closest target.ids target.fragment)


templateDiagnostic : String -> List String -> Repeated Problem -> Diagnostic
templateDiagnostic basePath pageUrls repeated =
    let
        subject : String
        subject =
            Check.renderingSubject repeated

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
    case repeated.link of
        NoTarget target ->
            diagnostic "BROKEN LINK"
                (subject ++ " a link points to `" ++ target.href ++ "`, but the site has no page or file there.")
                (if target.repeatsBasePath then
                    Just ("`siteHref` adds the base path `" ++ basePath ++ "`; leave it out of the path.")

                 else
                    Hint.closest pageUrls (pathOf target.href)
                )

        LeavesSite href ->
            diagnostic "BROKEN LINK"
                (subject ++ " a link to `" ++ href ++ "` leaves the site, which is served under `" ++ basePath ++ "`.")
                (Just leavesSiteHint)

        NoFragment target ->
            diagnostic "MISSING FRAGMENT" (subject ++ " a link points to `" ++ target.href ++ "`, " ++ noElement target.fragment) (Hint.closest target.ids target.fragment)


leavesSite : String -> String
leavesSite basePath =
    "This link leaves the site, which is served under `" ++ basePath ++ "`."


leavesSiteHint : String
leavesSiteHint =
    "Use `siteHref` for a page of this site, or a full URL for another site on the same domain."


noElement : String -> String
noElement fragment =
    "but that page has no element with the id `" ++ fragment ++ "`."


{-| A link without its query and fragment, to compare with page URLs.
-}
pathOf : String -> String
pathOf href =
    String.split "#" href
        |> List.head
        |> Maybe.andThen (String.split "?" >> List.head)
        |> Maybe.withDefault href
