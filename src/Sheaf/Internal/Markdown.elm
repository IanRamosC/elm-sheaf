module Sheaf.Internal.Markdown exposing (Body, Context, Problem(..), Views, fromNode, render, headings)

{-| A document's Markdown body, and its renderer.

It is not exposed by the package so that only the host's decoded documents can
become a `Body`.

@docs Body, Context, Problem, Views, fromNode, render, headings

-}

import Dict exposing (Dict)
import Sheaf.Document as Document
import Sheaf.Html as Html exposing (Html)
import Sheaf.Html.Attributes as Attributes
import Sheaf.Internal.Component as Component exposing (Component, Kind(..))
import Sheaf.Internal.Html as Internal
import Sheaf.Internal.Image as Image
import Sheaf.Internal.Path as Path
import Sheaf.Internal.Protocol exposing (Alignment(..), CodeOptions, Highlight, LineKind(..), Node(..), Span, Token)
import Sheaf.Internal.Results as Results
import Sheaf.Ref as Ref exposing (Ref)


{-| The tree of one document.
-}
type Body
    = Body Node


{-| What rendering needs from the rest of the site. `resolve` gives the URL of
a document, or `Nothing` when it has no page, and `components` are the site's
components by name.

`ownUrl` is the URL of the document's own page, with the base path, or
`Nothing` when it has none, and `sourcePath` is where its file is.

-}
type alias Context =
    { resolve : Ref -> Maybe String
    , components : Dict String Component
    , ownUrl : Maybe String
    , basePath : String
    , sourcePath : String
    }


{-| Why a body could not be rendered, and where in it.

An `UnresolvedLink` is a link to a document that has no page; `id` is the
target as `"<collection>/<slug>"`. The caller knows why there is no page, so it
writes the diagnostic. A `Located` problem is already a whole diagnostic.

-}
type Problem
    = UnresolvedLink { span : Span, id : String }
    | Located { span : Span, title : String, message : String, hint : Maybe String }


{-| A body from the root of a decoded tree.
-}
fromNode : Node -> Body
fromNode =
    Body


{-| A body rendered for its own page, and its excerpt, for other pages: the
top-level nodes before its `::more`, or `Nothing` when it has none.
-}
type alias Views =
    { body : List Html
    , excerpt : Maybe (List Html)
    }


{-| The context, with the footnotes of the whole document, because a
reference anywhere may point to any of them.

An excerpt is shown on other pages, without the footnotes, and maybe beside
other excerpts, so `inExcerpt` leaves out what only makes sense on the
document's own page: heading ids, their links, and links to footnotes.

-}
type alias Scope =
    { resolve : Ref -> Maybe String
    , components : Dict String Component
    , ownUrl : Maybe String
    , basePath : String
    , sourcePath : String
    , footnotes : Dict String Footnote
    , inExcerpt : Bool
    }


{-| A footnote that is both referenced and defined. Only these are rendered:
a definition nobody references is dropped, and a reference to nothing stays
as the text that was written.

`references` holds where each reference is, in the order they are rendered,
because each one gets its own id and its own back link.

-}
type alias Footnote =
    { id : String
    , number : Int
    , references : List Span
    , content : List Node
    }


type alias Rendered =
    Result (List Problem) (List Html)


{-| Turn a body into HTML, or every problem in it, not just the first.

Code blocks become Shiki's markup, `pre.shiki > code.language-<lang>` with
a `span.line` per line, or a `mark`, `ins` or `del` for a line the fence's
options name. Headings get their `id` and a link to themselves, task-list
items get a disabled checkbox and footnotes are laid out as GitHub does.

The excerpt has the same nodes as the start of the body, so only the body's
problems are reported, once.

-}
render : Context -> Body -> Result (List Problem) Views
render context (Body tree) =
    let
        scope : Scope
        scope =
            { resolve = context.resolve
            , components = context.components
            , ownUrl = context.ownUrl
            , basePath = context.basePath
            , sourcePath = context.sourcePath
            , footnotes = footnotesOf tree
            , inExcerpt = False
            }

        body : Rendered
        body =
            merge (renderNode scope tree) (renderFootnotes scope)
    in
    case ( body, markerProblems tree ) of
        ( Ok html, [] ) ->
            Ok
                { body = html
                , excerpt =
                    -- The body rendered these nodes without a problem, and the
                    -- excerpt's scope only renders some of them more simply.
                    Maybe.map
                        (renderNodes { scope | inExcerpt = True } >> Result.withDefault [])
                        (excerptOf tree)
                }

        ( _, problems ) ->
            Err (List.foldl insertByPosition (Results.errors body) problems)


{-| Puts a problem before the first one written after it. The body's problems
keep the order they are rendered in, which puts footnotes last.
-}
insertByPosition : Problem -> List Problem -> List Problem
insertByPosition problem problems =
    case problems of
        first :: rest ->
            if startOf first <= startOf problem then
                first :: insertByPosition problem rest

            else
                problem :: problems

        [] ->
            [ problem ]


startOf : Problem -> ( Int, Int )
startOf problem =
    let
        span : Span
        span =
            case problem of
                UnresolvedLink link ->
                    link.span

                Located located ->
                    located.span
    in
    ( span.start.line, span.start.column )



-- COMBINING RESULTS


{-| Joins two renderings, keeping the problems of both so that one pass
reports every problem.
-}
merge : Rendered -> Rendered -> Rendered
merge left right =
    case ( left, right ) of
        ( Ok first, Ok second ) ->
            Ok (first ++ second)

        ( Err first, Err second ) ->
            Err (first ++ second)

        ( Err problems, Ok _ ) ->
            Err problems

        ( Ok _, Err problems ) ->
            Err problems


combine : List Rendered -> Rendered
combine =
    List.foldl (\next soFar -> merge soFar next) (Ok [])


renderNodes : Scope -> List Node -> Rendered
renderNodes scope nodes =
    combine (List.map (renderNode scope) nodes)


{-| An element around rendered children.
-}
element : (List Html -> Html) -> Rendered -> Rendered
element make children =
    Result.map (\inner -> [ make inner ]) children



-- NODES


renderNode : Scope -> Node -> Rendered
renderNode scope node =
    case node of
        Root container ->
            renderNodes scope container.children

        Paragraph container ->
            element (Html.p []) (renderNodes scope container.children)

        Heading heading ->
            if scope.inExcerpt then
                element (headingElement heading.depth []) (renderNodes scope heading.children)

            else
                element (headingElement heading.depth (idAttribute heading.id))
                    (Result.map (\children -> children ++ selfLink heading.id) (renderNodes scope heading.children))

        Text text ->
            Ok [ Html.text text.value ]

        Emphasis container ->
            element (Html.em []) (renderNodes scope container.children)

        Strong container ->
            element (Html.strong []) (renderNodes scope container.children)

        Delete container ->
            element (Html.del []) (renderNodes scope container.children)

        InlineCode code ->
            Ok [ Html.code [] [ Html.text code.value ] ]

        Code block ->
            Ok [ codeBlock block.lang block.options block.highlight ]

        Blockquote container ->
            element (Html.blockquote []) (renderNodes scope container.children)

        ListBlock list ->
            element (listElement list) (combine (List.map (renderListItem scope list.spread) list.children))

        ListItem item ->
            renderListItem scope True (ListItem item)

        ThematicBreak _ ->
            Ok [ Html.hr [] [] ]

        Break _ ->
            Ok [ Html.br [] [] ]

        Link link ->
            element (linkElement scope link) (renderNodes scope link.children)

        SheafLink link ->
            renderSheafLink scope link

        Image image ->
            Ok [ Image.view (withTitle image.title []) (Image.fromProtocol image) ]

        Table table ->
            renderTable scope table.align table.children

        TableRow container ->
            element (Html.tr []) (renderNodes scope container.children)

        TableCell container ->
            element (Html.td []) (renderNodes scope container.children)

        FootnoteDefinition _ ->
            Ok []

        FootnoteReference reference ->
            Ok [ footnoteReference scope reference ]

        ContainerDirective directive ->
            renderDirective scope Container directive (renderNodes scope directive.children)

        LeafDirective directive ->
            if directive.name == Component.excerptMarker then
                -- A marker anywhere is either the excerpt's end or one of `markerProblems`.
                Ok []

            else
                renderDirective scope Leaf directive (Ok [])


{-| The children of a directive are rendered even when it has problems, so
that the problems inside them are reported too.
-}
renderDirective : Scope -> Kind -> { a | position : Span, name : String, attributes : List ( String, String ) } -> Rendered -> Rendered
renderDirective scope kind directive children =
    let
        view : Result (List Problem) (List Html -> Html)
        view =
            Component.use scope.components { kind = kind, name = directive.name, attributes = directive.attributes }
                |> Result.mapError
                    (List.map
                        (\problem ->
                            Located { span = directive.position, title = problem.title, message = problem.message, hint = problem.hint }
                        )
                    )
    in
    case ( view, children ) of
        ( Ok make, Ok inner ) ->
            Ok [ make inner ]

        _ ->
            Err (Results.errors view ++ Results.errors children)


headingElement : Int -> List Html.Attribute -> List Html -> Html
headingElement depth =
    case depth of
        1 ->
            Html.h1

        2 ->
            Html.h2

        3 ->
            Html.h3

        4 ->
            Html.h4

        5 ->
            Html.h5

        _ ->
            Html.h6


{-| A heading's `id`, left out when it is empty, since an empty `id` is not
valid HTML.
-}
idAttribute : String -> List Html.Attribute
idAttribute id =
    if String.isEmpty id then
        []

    else
        [ Attributes.id id ]


{-| The link a heading ends with, to itself. The `#` is decorative: the link
is named by the heading's text. A heading without an id has nothing to link
to.
-}
selfLink : String -> List Html
selfLink id =
    if String.isEmpty id then
        []

    else
        [ Html.text " "
        , Html.a
            [ Attributes.class "heading-link"
            , Attributes.href ("#" ++ id)
            , Attributes.attribute "aria-labelledby" id
            ]
            [ Html.text "#" ]
        ]


{-| A link to a URL with a scheme or a host is written as it is. Any other is
a path in the site, written in full: the base path goes in front of a path
from the root, and a relative path or a fragment is resolved against the
document's own page, because a template may show the body on any page.
-}
linkElement : Scope -> { a | destination : Span, url : String, title : Maybe String } -> List Html -> Html
linkElement scope link =
    if Path.hasScheme link.url || String.startsWith "//" link.url then
        Html.a (withTitle link.title [ Attributes.href link.url ])

    else if String.startsWith "/" link.url then
        markdownLink scope link (Path.join scope.basePath link.url)

    else
        markdownLink scope
            link
            (scope.ownUrl
                |> Maybe.map (\ownUrl -> Path.resolve ownUrl link.url)
                |> Maybe.withDefault link.url
            )


markdownLink : Scope -> { a | destination : Span, url : String, title : Maybe String } -> String -> List Html -> Html
markdownLink scope link href =
    Internal.markdownLink { href = href, written = link.url, sourcePath = scope.sourcePath, span = link.destination } (withTitle link.title [])


withTitle : Maybe String -> List Html.Attribute -> List Html.Attribute
withTitle title attributes =
    attributes ++ List.filterMap identity [ Maybe.map Attributes.title title ]


{-| The markup of Shiki's `codeToHtml`, so that Shiki's documented CSS for
light and dark themes applies. Lines are joined by newlines, with none after
the last, as Shiki does.

A line the options mark, insert or delete is a `mark`, `ins` or `del` instead
of a `span`, still with the class `line`, and line numbers add the class
`line-numbers` to the `pre`.

-}
codeBlock : Maybe String -> CodeOptions -> Highlight -> Html
codeBlock language options highlight =
    let
        languageClass : List Html.Attribute
        languageClass =
            case language of
                Just name ->
                    [ Attributes.class ("language-" ++ name) ]

                Nothing ->
                    []

        kinds : Dict Int LineKind
        kinds =
            Dict.fromList (List.map (\{ line, kind } -> ( line, kind )) options.lines)

        codeLine : Int -> List Token -> Html
        codeLine index tokens =
            lineElement (Dict.get (index + 1) kinds) [ Attributes.class "line" ] (List.map codeToken tokens)

        -- The stylesheet reads the width, so a block of 1,000 lines or more lines up.
        preStyle : String
        preStyle =
            if options.lineNumbers then
                highlight.style
                    ++ ";--line-number-width:"
                    ++ String.fromInt (max 3 (String.length (String.fromInt (List.length highlight.lines))))
                    ++ "ch"

            else
                highlight.style
    in
    Html.pre
        [ Attributes.class
            (if options.lineNumbers then
                "shiki line-numbers"

             else
                "shiki"
            )
        , Attributes.attribute "style" preStyle
        , Attributes.attribute "tabindex" "0"
        ]
        [ Html.code languageClass
            (highlight.lines
                |> List.indexedMap codeLine
                |> List.intersperse (Html.text "\n")
            )
        ]


lineElement : Maybe LineKind -> List Html.Attribute -> List Html -> Html
lineElement kind =
    case kind of
        Just Marked ->
            Html.node "mark"

        Just Inserted ->
            Html.node "ins"

        Just Deleted ->
            Html.del

        Nothing ->
            Html.span


codeToken : Token -> Html
codeToken token =
    if String.isEmpty token.style then
        Html.span [] [ Html.text token.content ]

    else
        Html.span [ Attributes.attribute "style" token.style ] [ Html.text token.content ]


renderSheafLink :
    Scope
    -> { a | position : Span, destination : Span, collection : String, slug : String, fragment : Maybe String, title : Maybe String, children : List Node }
    -> Rendered
renderSheafLink scope link =
    let
        id : String
        id =
            link.collection ++ "/" ++ link.slug
    in
    case scope.resolve (Ref.fromId id) of
        Just url ->
            element
                (markdownLink scope
                    { destination = link.destination
                    , url = link.collection ++ ":" ++ link.slug ++ fragmentSuffix link.fragment
                    , title = link.title
                    }
                    (url ++ fragmentSuffix link.fragment)
                )
                (renderNodes scope link.children)

        Nothing ->
            Err [ UnresolvedLink { span = link.position, id = id } ]


fragmentSuffix : Maybe String -> String
fragmentSuffix fragment =
    case fragment of
        Just name ->
            "#" ++ name

        Nothing ->
            ""



-- LISTS


listElement : { a | ordered : Bool, start : Maybe Int } -> List Html -> Html
listElement list =
    if list.ordered then
        case list.start of
            Just first ->
                if first == 1 then
                    Html.ol []

                else
                    Html.ol [ Attributes.attribute "start" (String.fromInt first) ]

            Nothing ->
                Html.ol []

    else
        Html.ul []


{-| In a tight list the items hold their text directly, not in paragraphs. In
a loose one a task item's checkbox goes inside its first paragraph, as on
GitHub, so that it sits on the line of the text.
-}
renderListItem : Scope -> Bool -> Node -> Rendered
renderListItem scope spread node =
    case node of
        ListItem item ->
            case ( item.checked, spread, item.children ) of
                ( Just isChecked, True, (Paragraph first) :: rest ) ->
                    element (Html.li [ Attributes.class "task-list-item" ])
                        (merge
                            (element (Html.p []) (withCheckbox isChecked (renderNodes scope first.children)))
                            (renderNodes scope rest)
                        )

                ( Just isChecked, _, _ ) ->
                    element (Html.li [ Attributes.class "task-list-item" ])
                        (withCheckbox isChecked (renderItemContent scope spread item.children))

                ( Nothing, _, _ ) ->
                    element (Html.li []) (renderItemContent scope spread item.children)

        other ->
            renderNode scope other


renderItemContent : Scope -> Bool -> List Node -> Rendered
renderItemContent scope spread children =
    if spread then
        renderNodes scope children

    else
        combine (List.map (renderTightBlock scope) children)


renderTightBlock : Scope -> Node -> Rendered
renderTightBlock scope node =
    case node of
        Paragraph container ->
            renderNodes scope container.children

        other ->
            renderNode scope other


withCheckbox : Bool -> Rendered -> Rendered
withCheckbox isChecked =
    Result.map
        (\inner ->
            Html.input [ Attributes.type_ "checkbox", Attributes.checked isChecked, Attributes.disabled True ] []
                :: Html.text " "
                :: inner
        )



-- TABLES


renderTable : Scope -> List (Maybe Alignment) -> List Node -> Rendered
renderTable scope alignments rows =
    case rows of
        header :: body ->
            let
                head : Rendered
                head =
                    element (Html.thead []) (renderRow scope Html.th alignments header)

                bodyRows : Rendered
                bodyRows =
                    if List.isEmpty body then
                        Ok []

                    else
                        element (Html.tbody []) (combine (List.map (renderRow scope Html.td alignments) body))
            in
            element (Html.table []) (merge head bodyRows)

        [] ->
            element (Html.table []) (Ok [])


renderRow : Scope -> (List Html.Attribute -> List Html -> Html) -> List (Maybe Alignment) -> Node -> Rendered
renderRow scope cellElement alignments row =
    case row of
        TableRow container ->
            element (Html.tr [])
                (combine
                    (List.indexedMap
                        (\column cell -> renderCell scope cellElement (alignmentOf column alignments) cell)
                        container.children
                    )
                )

        other ->
            renderNode scope other


renderCell : Scope -> (List Html.Attribute -> List Html -> Html) -> Maybe Alignment -> Node -> Rendered
renderCell scope cellElement alignment cell =
    case cell of
        TableCell container ->
            element (cellElement (alignmentStyle alignment)) (renderNodes scope container.children)

        other ->
            renderNode scope other


alignmentOf : Int -> List (Maybe Alignment) -> Maybe Alignment
alignmentOf column alignments =
    alignments
        |> List.drop column
        |> List.head
        |> Maybe.andThen identity


alignmentStyle : Maybe Alignment -> List Html.Attribute
alignmentStyle alignment =
    case alignment of
        Just AlignLeft ->
            [ textAlign "left" ]

        Just AlignCenter ->
            [ textAlign "center" ]

        Just AlignRight ->
            [ textAlign "right" ]

        Nothing ->
            []


textAlign : String -> Html.Attribute
textAlign side =
    Attributes.attribute "style" ("text-align: " ++ side)



-- FOOTNOTES


{-| Footnotes are numbered by their first reference, as on GitHub. The body
is read first, then each rendered definition in turn, which is the order they
appear on the page. A definition nobody references is never read, so the
references in it do not count.

Identifiers arrive URL-safe from the host and are only lower-cased, which
keeps them valid in an `id` and a fragment.

-}
footnotesOf : Node -> Dict String Footnote
footnotesOf tree =
    let
        -- The first definition of an identifier wins, so the list is reversed
        -- because `Dict.fromList` keeps the last.
        definitions : Dict String (List Node)
        definitions =
            descendants tree
                |> List.filterMap
                    (\node ->
                        case node of
                            FootnoteDefinition definition ->
                                Just ( footnoteId definition.identifier, definition.children )

                            _ ->
                                Nothing
                    )
                |> List.reverse
                |> Dict.fromList

        addReference :
            { position : Span, identifier : String }
            -> ( Dict String Footnote, List (List Node) )
            -> ( Dict String Footnote, List (List Node) )
        addReference reference ( footnotes, newlyNumbered ) =
            let
                id : String
                id =
                    footnoteId reference.identifier
            in
            case ( Dict.get id footnotes, Dict.get id definitions ) of
                ( Just footnote, _ ) ->
                    ( Dict.insert id { footnote | references = footnote.references ++ [ reference.position ] } footnotes
                    , newlyNumbered
                    )

                ( Nothing, Just content ) ->
                    ( Dict.insert id
                        { id = id
                        , number = Dict.size footnotes + 1
                        , references = [ reference.position ]
                        , content = content
                        }
                        footnotes
                    , newlyNumbered ++ [ content ]
                    )

                ( Nothing, Nothing ) ->
                    ( footnotes, newlyNumbered )

        collect : List (List Node) -> Dict String Footnote -> Dict String Footnote
        collect toRead footnotes =
            case toRead of
                [] ->
                    footnotes

                nodes :: rest ->
                    let
                        ( withReferences, newlyNumbered ) =
                            List.foldl addReference ( footnotes, [] ) (List.concatMap referencesIn nodes)
                    in
                    collect (rest ++ newlyNumbered) withReferences
    in
    collect [ [ tree ] ] Dict.empty


{-| The references a node renders, leaving out definitions, which are rendered
apart from where they are written.
-}
referencesIn : Node -> List { position : Span, identifier : String }
referencesIn node =
    case node of
        FootnoteReference reference ->
            [ reference ]

        FootnoteDefinition _ ->
            []

        _ ->
            List.concatMap referencesIn (childrenOf node)


footnoteId : String -> String
footnoteId =
    String.toLower


descendants : Node -> List Node
descendants node =
    node :: List.concatMap descendants (childrenOf node)


childrenOf : Node -> List Node
childrenOf node =
    case node of
        Root container ->
            container.children

        Paragraph container ->
            container.children

        Heading heading ->
            heading.children

        Emphasis container ->
            container.children

        Strong container ->
            container.children

        Delete container ->
            container.children

        Blockquote container ->
            container.children

        ListBlock list ->
            list.children

        ListItem item ->
            item.children

        Link link ->
            link.children

        SheafLink link ->
            link.children

        Table table ->
            table.children

        TableRow container ->
            container.children

        TableCell container ->
            container.children

        FootnoteDefinition definition ->
            definition.children

        ContainerDirective directive ->
            directive.children

        Text _ ->
            []

        InlineCode _ ->
            []

        Code _ ->
            []

        ThematicBreak _ ->
            []

        Break _ ->
            []

        Image _ ->
            []

        FootnoteReference _ ->
            []

        LeafDirective _ ->
            []


footnoteReference : Scope -> { position : Span, identifier : String } -> Html
footnoteReference scope reference =
    case Dict.get (footnoteId reference.identifier) scope.footnotes of
        Just footnote ->
            if scope.inExcerpt then
                Html.sup [] [ Html.text (String.fromInt footnote.number) ]

            else
                Html.sup []
                    [ Html.a
                        (List.concat
                            [ [ Attributes.href ("#user-content-fn-" ++ footnote.id) ]
                            , case indexOf reference.position footnote.references of
                                Just index ->
                                    [ Attributes.id (referenceId footnote index) ]

                                Nothing ->
                                    []
                            , [ Internal.booleanAttribute "data-footnote-ref" True ]
                            ]
                        )
                        [ Html.text (String.fromInt footnote.number) ]
                    ]

        Nothing ->
            Html.text ("[^" ++ reference.identifier ++ "]")


{-| The id of a footnote's reference, counting from 1. Only the first one goes
without a suffix, as on GitHub.
-}
referenceId : Footnote -> Int -> String
referenceId footnote index =
    if index == 1 then
        "user-content-fnref-" ++ footnote.id

    else
        "user-content-fnref-" ++ footnote.id ++ "-" ++ String.fromInt index


indexOf : a -> List a -> Maybe Int
indexOf wanted items =
    items
        |> List.indexedMap (\index item -> ( index + 1, item ))
        |> List.filter (\( _, item ) -> item == wanted)
        |> List.head
        |> Maybe.map Tuple.first


renderFootnotes : Scope -> Rendered
renderFootnotes scope =
    if Dict.isEmpty scope.footnotes then
        Ok []

    else
        scope.footnotes
            |> Dict.values
            |> List.sortBy .number
            |> List.map (renderFootnote scope)
            |> combine
            |> element
                (\items ->
                    Html.section
                        [ Internal.booleanAttribute "data-footnotes" True, Attributes.class "footnotes" ]
                        [ Html.ol [] items ]
                )


{-| The back links, one for each reference, go at the end of the last
paragraph, as on GitHub.
-}
renderFootnote : Scope -> Footnote -> Rendered
renderFootnote scope footnote =
    let
        backLinks : List Html
        backLinks =
            List.indexedMap (\index _ -> backLinkTo footnote (index + 1)) footnote.references
                |> List.concat

        content : Rendered
        content =
            case List.reverse footnote.content of
                (Paragraph last) :: before ->
                    merge
                        (renderNodes scope (List.reverse before))
                        (element (Html.p []) (Result.map (\inner -> inner ++ backLinks) (renderNodes scope last.children)))

                _ ->
                    merge (renderNodes scope footnote.content) (Ok [ Html.p [] backLinks ])
    in
    element (Html.li [ Attributes.id ("user-content-fn-" ++ footnote.id) ]) content


{-| Only later back links are told apart, with the index of their reference,
as on GitHub.
-}
backLinkTo : Footnote -> Int -> List Html
backLinkTo footnote index =
    let
        ( label, mark ) =
            if index == 1 then
                ( String.fromInt footnote.number, [ Html.text "↩" ] )

            else
                ( String.fromInt footnote.number ++ "-" ++ String.fromInt index
                , [ Html.text "↩", Html.sup [] [ Html.text (String.fromInt index) ] ]
                )
    in
    [ Html.text " "
    , Html.a
        [ Attributes.href ("#" ++ referenceId footnote index)
        , Internal.booleanAttribute "data-footnote-backref" True
        , Attributes.attribute "aria-label" ("Back to reference " ++ label)
        ]
        mark
    ]



-- EXCERPTS


markerAt : Node -> Maybe { position : Span, attributes : List ( String, String ) }
markerAt node =
    case node of
        LeafDirective directive ->
            if directive.name == Component.excerptMarker then
                Just { position = directive.position, attributes = directive.attributes }

            else
                Nothing

        _ ->
            Nothing


{-| The top-level nodes before the marker, or `Nothing` when there is none.
-}
excerptOf : Node -> Maybe (List Node)
excerptOf tree =
    let
        before : List Node -> Maybe (List Node)
        before nodes =
            case nodes of
                [] ->
                    Nothing

                first :: rest ->
                    if markerAt first == Nothing then
                        Maybe.map ((::) first) (before rest)

                    else
                        Just []
    in
    before (topLevel tree)


{-| A marker anywhere but at the top level, or after another, or with
attributes, would leave the excerpt's end unclear, so each is a problem.
-}
markerProblems : Node -> List Problem
markerProblems tree =
    let
        markers : List Node -> List { position : Span, attributes : List ( String, String ) }
        markers =
            List.filterMap markerAt

        nested : List ( Span, String )
        nested =
            topLevel tree
                |> List.concatMap (childrenOf >> List.concatMap descendants)
                |> markers
                |> List.map
                    (\marker ->
                        ( marker.position
                        , "The excerpt ends at a `::more` on a line of its own, outside components, lists and quotes."
                        )
                    )

        atTopLevel : List ( Span, String )
        atTopLevel =
            case markers (topLevel tree) of
                first :: later ->
                    (if List.isEmpty first.attributes then
                        []

                     else
                        [ ( first.position, markerWithExtras ) ]
                    )
                        ++ List.map
                            (\marker ->
                                ( marker.position
                                , "This document already has a `::more` at line " ++ String.fromInt first.position.start.line ++ "."
                                )
                            )
                            later

                [] ->
                    []
    in
    (atTopLevel ++ nested)
        |> List.sortBy (\( span, _ ) -> ( span.start.line, span.start.column ))
        |> List.map
            (\( span, message ) ->
                Located
                    { span = span
                    , title = "BAD EXCERPT MARKER"
                    , message = message
                    , hint = Just "Put one `::more` on its own line where the excerpt should end."
                    }
            )


{-| The host reports a marker with a label in the same words, since a label
never reaches Elm.
-}
markerWithExtras : String
markerWithExtras =
    "The `::more` that ends the excerpt takes no attributes and no label."


topLevel : Node -> List Node
topLevel tree =
    case tree of
        Root container ->
            container.children

        _ ->
            []



-- HEADINGS


{-| Every heading of a tree, at any depth and inside any block, in the order
the page shows them: the body's first, then each footnote's, in the order the
footnotes are rendered at the end of the page. A definition nobody references
is not rendered, so its headings are not listed, and one nested in another
definition is listed only through its own footnote.
-}
headings : Node -> List Document.Heading
headings tree =
    headingsOutsideDefinitions (topLevel tree)
        ++ (footnotesOf tree
                |> Dict.values
                |> List.sortBy .number
                |> List.concatMap (.content >> headingsOutsideDefinitions)
           )


headingsOutsideDefinitions : List Node -> List Document.Heading
headingsOutsideDefinitions nodes =
    List.concatMap
        (\node ->
            case node of
                FootnoteDefinition _ ->
                    []

                Heading heading ->
                    { depth = heading.depth, id = heading.id, text = collapseWhitespace (plainText node) }
                        :: headingsOutsideDefinitions (childrenOf node)

                _ ->
                    headingsOutsideDefinitions (childrenOf node)
        )
        nodes


{-| A heading's text as a reader sees it: trimmed, with each run of spaces and
line breaks, such as a setext heading's, made one space.
-}
collapseWhitespace : String -> String
collapseWhitespace text =
    String.join " " (String.words text)


{-| The text a heading's id is made from, as the host makes it: text and
inline code, without images or footnote references.
-}
plainText : Node -> String
plainText node =
    case node of
        Text text ->
            text.value

        InlineCode code ->
            code.value

        _ ->
            String.concat (List.map plainText (childrenOf node))
