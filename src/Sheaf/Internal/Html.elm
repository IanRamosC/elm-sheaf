module Sheaf.Internal.Html exposing
    ( Html, Attribute, Url(..), GroupLink, MarkdownLink, HtmlProblem(..)
    , text, node, attribute, booleanAttribute, sitePathAttribute, siteSrcset, link, linkWith, groupLink, groupLinkWith, markdownLink
    , script
    , attributeName
    , Links, links, resolveUrls, rewriteUrls
    , withoutHeadingLinks
    , toString, document, problems
    )

{-| The HTML tree behind `Sheaf.Html`, and everything that interprets it.

It is not exposed by the package so templates cannot build or inspect the tree
directly.

@docs Html, Attribute, Url, GroupLink, MarkdownLink, HtmlProblem
@docs text, node, attribute, booleanAttribute, sitePathAttribute, siteSrcset, link, linkWith, groupLink, groupLinkWith, markdownLink
@docs script
@docs attributeName
@docs Links, links, resolveUrls, rewriteUrls
@docs withoutHeadingLinks
@docs toString, document, problems

-}

import Sheaf.Internal.Path as Path
import Sheaf.Internal.Protocol exposing (Span)
import Sheaf.Internal.Utf16 as Utf16
import Sheaf.Ref exposing (Ref)


{-| A piece of a page: text, an element, a link whose URL is not known
until the whole site is rendered, or a `<script>` that links a file.
-}
type Html
    = Text String
    | Element String (List Attribute) (List Html)
    | Link Url (List Html)
    | Script (List Attribute)


{-| An attribute of an element. A `Deferred` value is a URL that is not known
until the whole site is rendered, and so is each path of a `SiteSrcset`.
-}
type Attribute
    = Valued String String
    | Flag String Bool
    | Deferred String Url
    | SiteSrcset (List { path : String, width : Int })


{-| A URL that only the renderer can write, because it depends on the site's
routes or its base path, or that it checks, as it does a Markdown link's.
-}
type Url
    = DocumentUrl Ref
    | SitePath String
    | GroupUrl GroupLink
    | MarkdownUrl MarkdownLink


{-| The page of the group of `value` made by the `groupedBy` route with
`pattern`.
-}
type alias GroupLink =
    { pattern : String
    , value : String
    }


{-| A link written in a document's Markdown: its final `href`, the
destination as the author wrote it (a link to a document as its id and
fragment), and where it is written, so that a problem with it is reported
there, in the author's words, whichever page shows the document.
-}
type alias MarkdownLink =
    { href : String
    , written : String
    , sourcePath : String
    , span : Span
    }


{-| Something that makes a tree impossible to render faithfully.

Building a tree cannot fail in Elm, so these are found when the tree is
rendered.

-}
type HtmlProblem
    = InvalidTagName String
    | InvalidAttributeName { tag : String, name : String }
    | RawTextElement String
    | InvalidSitePath { tag : String, name : String, path : String }


{-| Plain text, escaped when rendered.
-}
text : String -> Html
text =
    Text


{-| An element with any tag name.
-}
node : String -> List Attribute -> List Html -> Html
node =
    Element


{-| An attribute with any name and a text value.
-}
attribute : String -> String -> Attribute
attribute =
    Valued


{-| An attribute that is present or absent, like `checked`.
-}
booleanAttribute : String -> Bool -> Attribute
booleanAttribute =
    Flag


{-| An attribute whose value is a path from the root of the site, given the
base path by [`resolveUrls`](#resolveUrls).
-}
sitePathAttribute : String -> String -> Attribute
sitePathAttribute name path =
    Deferred name (SitePath path)


{-| A `srcset` of files at the given widths, with paths from the root of the
site that [`resolveUrls`](#resolveUrls) gives the base path.
-}
siteSrcset : List { path : String, width : Int } -> Attribute
siteSrcset =
    SiteSrcset


{-| A link to a document, resolved to an `<a href>` by
[`resolveUrls`](#resolveUrls).
-}
link : Ref -> List Html -> Html
link ref =
    Link (DocumentUrl ref)


{-| A link to a document that carries attributes. Its `href` is always the
document's URL, so an `href` among the attributes is dropped, however it is
written, instead of competing with the one [`resolveUrls`](#resolveUrls)
writes.
-}
linkWith : List Attribute -> Ref -> List Html -> Html
linkWith attributes ref =
    Element "a" (Deferred "href" (DocumentUrl ref) :: List.filter (not << isHref) attributes)


{-| A link to the page of a group, resolved to an `<a href>` by
[`resolveUrls`](#resolveUrls).
-}
groupLink : String -> String -> List Html -> Html
groupLink pattern value =
    Link (GroupUrl { pattern = pattern, value = value })


{-| [`linkWith`](#linkWith) for the page of a group.
-}
groupLinkWith : List Attribute -> String -> String -> List Html -> Html
groupLinkWith attributes pattern value =
    Element "a" (Deferred "href" (GroupUrl { pattern = pattern, value = value }) :: List.filter (not << isHref) attributes)


isHref : Attribute -> Bool
isHref attr =
    case attr of
        Valued name _ ->
            String.toLower name == "href"

        Flag name _ ->
            String.toLower name == "href"

        Deferred name _ ->
            String.toLower name == "href"

        SiteSrcset _ ->
            False


{-| An `<a>` for a link written in Markdown, whose `href`
[`resolveUrls`](#resolveUrls) writes.
-}
markdownLink : MarkdownLink -> List Attribute -> List Html -> Html
markdownLink target attributes =
    Element "a" (Deferred "href" (MarkdownUrl target) :: attributes)


{-| A `<script>` element with no content, which only `Sheaf.Head` makes, to
link a script file. An element named `script` made any other way is a
[`RawTextElement`](#HtmlProblem), so a template cannot write a script inline.
-}
script : List Attribute -> Html
script =
    Script



-- URLS


{-| The URLs and ids of a tree: `deferred` has every URL it leaves to the
renderer, `written` every URL it already has (the value of each `href` and
`src`, and each URL of a `srcset`), and `ids` the `id` of every element,
each in document order.
-}
type alias Links =
    { deferred : List Url
    , written : List String
    , ids : List String
    }


{-| The links of the trees, found in one walk, since checking them walks every
page of the site.
-}
links : List Html -> Links
links trees =
    List.foldr addLinks { deferred = [], written = [], ids = [] } trees


addLinks : Html -> Links -> Links
addLinks html found =
    case html of
        Text _ ->
            found

        Element _ attributes children ->
            List.foldr addAttributeLinks (List.foldr addLinks found children) attributes

        Link url children ->
            let
                inside : Links
                inside =
                    List.foldr addLinks found children
            in
            { inside | deferred = url :: inside.deferred }

        Script _ ->
            found


addAttributeLinks : Attribute -> Links -> Links
addAttributeLinks attr found =
    case attr of
        Valued name value ->
            if name == "href" || name == "src" then
                { found | written = value :: found.written }

            else if name == "srcset" then
                { found | written = List.map Tuple.first (srcsetCandidates (String.toList value)) ++ found.written }

            else if name == "id" then
                { found | ids = value :: found.ids }

            else
                found

        Flag _ _ ->
            found

        Deferred _ url ->
            { found | deferred = url :: found.deferred }

        SiteSrcset candidates ->
            { found | deferred = List.map (.path >> SitePath) candidates ++ found.deferred }


{-| Write every URL the tree leaves to the renderer, in one pass, so that
links and site paths cannot disagree about how a URL is found. A URL that
`resolve` cannot write is left as it is.
-}
resolveUrls : (Url -> Maybe String) -> Html -> Html
resolveUrls resolve html =
    case html of
        Text _ ->
            html

        Element tag attributes children ->
            Element tag
                (List.map (resolveAttribute resolve) attributes)
                (List.map (resolveUrls resolve) children)

        Link url children ->
            case resolve url of
                Just href ->
                    Element "a" [ Valued "href" href ] (List.map (resolveUrls resolve) children)

                Nothing ->
                    Link url (List.map (resolveUrls resolve) children)

        Script _ ->
            html


resolveAttribute : (Url -> Maybe String) -> Attribute -> Attribute
resolveAttribute resolve attr =
    case attr of
        Deferred name url ->
            resolve url
                |> Maybe.map (Valued name)
                |> Maybe.withDefault attr

        SiteSrcset candidates ->
            candidates
                |> List.map (\{ path, width } -> Maybe.map (\url -> url ++ " " ++ String.fromInt width ++ "w") (resolve (SitePath path)))
                |> List.foldr (Maybe.map2 (::)) (Just [])
                |> Maybe.map (String.join ", " >> Valued "srcset")
                |> Maybe.withDefault attr

        _ ->
            attr


{-| Rewrite the value of every `href` and `src`, and every URL of a `srcset`,
that the tree already has, as a feed does to make each of them absolute.
-}
rewriteUrls : (String -> String) -> Html -> Html
rewriteUrls rewrite html =
    case html of
        Text _ ->
            html

        Element tag attributes children ->
            Element tag
                (List.map (rewriteAttribute rewrite) attributes)
                (List.map (rewriteUrls rewrite) children)

        Link url children ->
            Link url (List.map (rewriteUrls rewrite) children)

        Script _ ->
            html


rewriteAttribute : (String -> String) -> Attribute -> Attribute
rewriteAttribute rewrite attr =
    case attr of
        Valued name value ->
            if name == "href" || name == "src" then
                Valued name (rewrite value)

            else if name == "srcset" then
                Valued name (rewriteSrcset rewrite value)

            else
                attr

        _ ->
            attr


rewriteSrcset : (String -> String) -> String -> String
rewriteSrcset rewrite srcset =
    srcsetCandidates (String.toList srcset)
        |> List.map
            (\( url, descriptors ) ->
                if String.isEmpty descriptors then
                    rewrite url

                else
                    rewrite url ++ " " ++ descriptors
            )
        |> String.join ", "


{-| The URL and descriptors of each candidate of a `srcset`, split as HTML
does: a URL runs to the next whitespace, and a comma at its end ends the
candidate, so the commas inside a `data:` URL stay part of it.
-}
srcsetCandidates : List Char -> List ( String, String )
srcsetCandidates chars =
    case dropWhile (\c -> isSpace c || c == ',') chars of
        [] ->
            []

        start ->
            let
                ( url, afterUrl ) =
                    span (not << isSpace) start
            in
            if String.endsWith "," (String.fromList url) then
                ( String.fromList (dropTrailingCommas url), "" ) :: srcsetCandidates afterUrl

            else
                let
                    ( descriptors, rest ) =
                        span ((/=) ',') afterUrl
                in
                ( String.fromList url, String.trim (String.fromList descriptors) ) :: srcsetCandidates rest


dropTrailingCommas : List Char -> List Char
dropTrailingCommas =
    List.reverse >> dropWhile ((==) ',') >> List.reverse


span : (a -> Bool) -> List a -> ( List a, List a )
span keep list =
    case list of
        first :: rest ->
            if keep first then
                Tuple.mapFirst ((::) first) (span keep rest)

            else
                ( [], list )

        [] ->
            ( [], [] )


dropWhile : (a -> Bool) -> List a -> List a
dropWhile drop list =
    Tuple.second (span drop list)


isSpace : Char -> Bool
isSpace c =
    c == ' ' || c == '\t' || c == '\n' || c == '\u{000C}' || c == '\u{000D}'



-- HEADING LINKS


{-| Take out the link each heading ends with, to itself, and the space before
it, as a feed does: feed readers show the link as a stray `#`.
-}
withoutHeadingLinks : Html -> Html
withoutHeadingLinks html =
    case html of
        Text _ ->
            html

        Element tag attributes children ->
            if isHeading tag then
                Element tag attributes (dropHeadingLink children)

            else
                Element tag attributes (List.map withoutHeadingLinks children)

        Link url children ->
            Link url (List.map withoutHeadingLinks children)

        Script _ ->
            html


isHeading : String -> Bool
isHeading tag =
    case tag of
        "h1" ->
            True

        "h2" ->
            True

        "h3" ->
            True

        "h4" ->
            True

        "h5" ->
            True

        "h6" ->
            True

        _ ->
            False


dropHeadingLink : List Html -> List Html
dropHeadingLink children =
    case children of
        [] ->
            []

        [ Text " ", Element "a" attributes _ ] ->
            if List.member (Valued "class" "heading-link") attributes then
                []

            else
                children

        child :: rest ->
            child :: dropHeadingLink rest



-- PROBLEMS


{-| Every problem in the tree, in document order.
-}
problems : Html -> List HtmlProblem
problems html =
    case html of
        Text _ ->
            []

        Element tag attributes children ->
            if not (isValidTagName tag) then
                [ InvalidTagName tag ]

            else if isRawTextElement tag then
                [ RawTextElement tag ]

            else
                List.filterMap (attributeProblem tag) attributes
                    ++ (if isVoidElement tag then
                            []

                        else
                            List.concatMap problems children
                       )

        Link _ children ->
            List.concatMap problems children

        Script attributes ->
            List.filterMap (attributeProblem "script") attributes


attributeProblem : String -> Attribute -> Maybe HtmlProblem
attributeProblem tag attr =
    if not (isValidAttributeName (attributeName attr)) then
        Just (InvalidAttributeName { tag = tag, name = attributeName attr })

    else
        case attr of
            Deferred name (SitePath path) ->
                if Path.isSitePath path then
                    Nothing

                else
                    Just (InvalidSitePath { tag = tag, name = name, path = path })

            SiteSrcset candidates ->
                candidates
                    |> List.filter (not << Path.isSitePath << .path)
                    |> List.head
                    |> Maybe.map (\{ path } -> InvalidSitePath { tag = tag, name = "srcset", path = path })

            _ ->
                Nothing


{-| The name of an attribute, as it is written.
-}
attributeName : Attribute -> String
attributeName attr =
    case attr of
        Valued name _ ->
            name

        Flag name _ ->
            name

        Deferred name _ ->
            name

        SiteSrcset _ ->
            "srcset"


isValidTagName : String -> Bool
isValidTagName =
    isName
        (\c -> Utf16.isOneUnit c && Char.isAlpha c)
        (\c -> Utf16.isOneUnit c && (Char.isAlphaNum c || c == '-'))


isValidAttributeName : String -> Bool
isValidAttributeName =
    isName
        (\c -> Utf16.isOneUnit c && (Char.isAlpha c || c == '_' || c == ':'))
        (\c -> Utf16.isOneUnit c && (Char.isAlphaNum c || c == '-' || c == '_' || c == ':' || c == '.'))


isName : (Char -> Bool) -> (Char -> Bool) -> String -> Bool
isName isFirst isRest name =
    case String.uncons name of
        Just ( first, rest ) ->
            isFirst first && String.all isRest rest

        Nothing ->
            False


{-| Their content is raw text in HTML, so escaping it would corrupt it.
-}
isRawTextElement : String -> Bool
isRawTextElement tag =
    case String.toLower tag of
        "script" ->
            True

        "style" ->
            True

        _ ->
            False


isVoidElement : String -> Bool
isVoidElement tag =
    case String.toLower tag of
        "area" ->
            True

        "base" ->
            True

        "br" ->
            True

        "col" ->
            True

        "embed" ->
            True

        "hr" ->
            True

        "img" ->
            True

        "input" ->
            True

        "link" ->
            True

        "meta" ->
            True

        "source" ->
            True

        "track" ->
            True

        "wbr" ->
            True

        _ ->
            False



-- RENDERING


{-| Render a tree as HTML.

Parts that [`problems`](#problems) reports are left out, and so is a URL that
was not resolved: a link has no `href`, and a site path has no attribute.

-}
toString : Html -> String
toString html =
    case html of
        Text content ->
            escape content

        Element tag attributes children ->
            if not (isValidTagName tag) || isRawTextElement tag then
                ""

            else if isVoidElement tag then
                "<" ++ tag ++ renderAttributes attributes ++ ">"

            else
                "<" ++ tag ++ renderAttributes attributes ++ ">" ++ renderAll children ++ "</" ++ tag ++ ">"

        Link _ children ->
            "<a>" ++ renderAll children ++ "</a>"

        Script attributes ->
            "<script" ++ renderAttributes attributes ++ "></script>"


renderAll : List Html -> String
renderAll =
    List.map toString >> String.concat


renderAttributes : List Attribute -> String
renderAttributes =
    List.map renderAttribute >> String.concat


renderAttribute : Attribute -> String
renderAttribute attr =
    if not (isValidAttributeName (attributeName attr)) then
        ""

    else
        case attr of
            Valued name value ->
                " " ++ name ++ "=\"" ++ escape value ++ "\""

            Flag name True ->
                " " ++ name

            Flag _ False ->
                ""

            Deferred _ _ ->
                ""

            SiteSrcset _ ->
                ""


{-| A complete page. The charset and the viewport come first so every page is
UTF-8 and fits a phone's screen without each template having to remember them.
-}
document : { lang : String, head : List Html, body : List Html } -> String
document page =
    String.concat
        [ "<!DOCTYPE html><html lang=\""
        , escape page.lang
        , "\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        , renderAll page.head
        , "</head><body>"
        , renderAll page.body
        , "</body></html>"
        ]


{-| Most text has nothing to escape, so it is returned as it is. The
ampersands are replaced first, so the entities that follow are not escaped
again.

The test looks for each character with `String.contains`, which compares
UTF-16 units: `String.any` would read a character followed by a lone low
surrogate as one `Char`, and miss it.

-}
escape : String -> String
escape string =
    if String.contains "&" string || String.contains "<" string || String.contains ">" string || String.contains "\"" string || String.contains "'" string then
        string
            |> String.replace "&" "&amp;"
            |> String.replace "<" "&lt;"
            |> String.replace ">" "&gt;"
            |> String.replace "\"" "&quot;"
            |> String.replace "'" "&#39;"

    else
        string
