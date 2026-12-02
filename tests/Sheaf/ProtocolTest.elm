module Sheaf.ProtocolTest exposing (suite)

import Dict
import Expect
import Json.Decode as Decode
import Json.Encode as Encode
import ProtocolFixtures
import Sheaf
import Sheaf.Internal.Protocol as Protocol exposing (Node(..), Severity(..))
import Sheaf.Internal.Render as Render
import Test exposing (Test, describe, test)
import Time


suite : Test
suite =
    describe "Sheaf.Internal.Protocol"
        [ requestTests
        , responseTests
        , versionTests
        ]


decodeRequest : String -> Result Decode.Error Protocol.Request
decodeRequest =
    Decode.decodeString Protocol.requestDecoder


span : Int -> Int -> Int -> Protocol.Span
span line startColumn endColumn =
    { start = { line = line, column = startColumn }
    , end = { line = line, column = endColumn }
    }


requestTests : Test
requestTests =
    describe "requestDecoder"
        [ test "decodes the build settings" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map .build
                    |> Expect.equal
                        (Ok { origin = "https://example.com", basePath = "/blog" })
        , test "decodes the slug table by value" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map .slugs
                    |> Expect.equal
                        (Ok
                            (Dict.fromList
                                [ ( "Elm", { slug = "elm", folded = "elm" } )
                                , ( "Café", { slug = "cafe", folded = "cafe" } )
                                ]
                            )
                        )
        , test "decodes the files written besides pages and the unchecked paths" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (\request -> ( List.member "robots.txt" request.files, request.uncheckedPaths ))
                    |> Expect.equal (Ok ( True, [ "/pagefind/" ] ))
        , test "decodes the hashed path of each stylesheet" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.stylesheets >> Dict.toList)
                    |> Expect.equal (Ok [ ( "css/style.css", "css/style.3f2a9c1e.css" ) ])
        , test "decodes the hashed path of each script" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.scripts >> Dict.toList)
                    |> Expect.equal (Ok [ ( "app.mjs", "app.4d5e6f70.mjs" ), ( "js/search.js", "js/search.9b1c2d3e.js" ) ])
        , test "decodes the names of the collections" <|
            \_ ->
                decodeRequest ProtocolFixtures.allNodesRequest
                    |> Result.map .collections
                    |> Expect.equal (Ok [ "pages", "posts" ])
        , test "decodes a document's identity and dates" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.documents >> List.map (\document -> { id = document.id, slug = document.slug, date = document.date, updated = document.updated }))
                    |> Expect.equal
                        (Ok
                            [ { id = "posts/hello-world"
                              , slug = "hello-world"
                              , date = Just { posix = Time.millisToPosix 1767225600000, isoDate = "2026-01-01", year = 2026, month = Time.Jan, day = 1 }
                              , updated = Nothing
                              }
                            ]
                        )
        , test "decodes the flags of a draft" <|
            \_ ->
                decodeRequest ProtocolFixtures.allNodesRequest
                    |> Result.map (List.map (\document -> ( document.draft, document.excluded, document.recovered )) << .documents)
                    |> Expect.equal (Ok [ ( True, True, False ) ])
        , test "decodes whether a document's Markdown was recovered" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (List.map .recovered << .documents)
                    |> Expect.equal (Ok [ True ])
        , test "keeps the frontmatter as JSON and its field positions by path" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map
                        (\request ->
                            List.map
                                (\document ->
                                    ( Decode.decodeValue (Decode.field "title" Decode.string) document.frontmatter
                                    , Dict.get "title" document.frontmatterPositions
                                    , Dict.get "tags.1" document.frontmatterPositions
                                    )
                                )
                                request.documents
                        )
                    |> Expect.equal
                        (Ok
                            [ ( Ok "Hello"
                              , Just { key = Just (span 2 1 6), value = span 2 8 13 }
                              , Just { key = Nothing, value = span 3 11 12 }
                              )
                            ]
                        )
        , test "decodes every kind of node" <|
            \_ ->
                decodeRequest ProtocolFixtures.allNodesRequest
                    |> Result.map (.documents >> List.map (.tree >> nodeKinds))
                    |> Expect.equal
                        (Ok
                            [ [ "heading", "paragraph", "code", "code", "blockquote", "list", "list", "thematicBreak", "table", "containerDirective", "leafDirective", "footnoteDefinition" ] ]
                        )
        , test "decodes a document's image as the host resolved it" <|
            \_ ->
                let
                    files : String -> List { path : String, width : Int }
                    files extension =
                        List.map (\width -> { path = "/_sheaf/images/36454e773ed1eac0-" ++ String.fromInt width ++ "." ++ extension, width = width }) [ 480, 600 ]
                in
                decodeRequest ProtocolFixtures.allNodesRequest
                    |> Result.map (.documents >> List.map .image)
                    |> Expect.equal
                        (Ok
                            [ Just
                                { url = "a.png"
                                , alt = "A cat"
                                , local =
                                    Just
                                        { src = "/_sheaf/images/36454e773ed1eac0-600.png"
                                        , width = 600
                                        , height = 400
                                        , variants =
                                            [ { mediaType = "image/png", files = files "png" }
                                            , { mediaType = "image/webp", files = files "webp" }
                                            ]
                                        }
                                }
                            ]
                        )
        , test "a document without an image has none" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.documents >> List.map .image)
                    |> Expect.equal (Ok [ Nothing ])
        , test "decodes a document's aliases" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.documents >> List.map .aliases)
                    |> Expect.equal (Ok [ [ "/2019/hello/", "/hello.html" ] ])
        , test "rejects another protocol version" <|
            \_ ->
                ProtocolFixtures.minimalRequest
                    |> String.replace "\"protocolVersion\": 10" "\"protocolVersion\": 7"
                    |> decodeRequest
                    |> Result.mapError (always ())
                    |> Expect.equal (Err ())
        , test "finds the position of a field named after an object property" <|
            \_ ->
                decodeRequest ProtocolFixtures.minimalRequest
                    |> Result.map (.documents >> List.map (.frontmatterPositions >> Dict.get "hasOwnProperty"))
                    |> Expect.equal (Ok [ Just { key = Just (span 4 1 15), value = span 4 17 20 } ])
        ]


nodeKinds : Node -> List String
nodeKinds node =
    case node of
        Root { children } ->
            List.map kind children

        _ ->
            []


kind : Node -> String
kind node =
    case node of
        Heading _ ->
            "heading"

        Paragraph _ ->
            "paragraph"

        Code _ ->
            "code"

        Blockquote _ ->
            "blockquote"

        ListBlock _ ->
            "list"

        ThematicBreak _ ->
            "thematicBreak"

        Table _ ->
            "table"

        ContainerDirective _ ->
            "containerDirective"

        LeafDirective _ ->
            "leafDirective"

        FootnoteDefinition _ ->
            "footnoteDefinition"

        _ ->
            "other"


responseTests : Test
responseTests =
    describe "encodeResponse"
        [ test "produces the response fixture" <|
            \_ ->
                let
                    response : Protocol.Response
                    response =
                        { site =
                            { title = "Example"
                            , description = "A site."
                            , author = { name = "Ada", email = Nothing }
                            , language = "en"
                            }
                        , pages =
                            [ { path = "posts/hello-world/index.html", html = "<p>Hello</p>", aliasOf = Nothing }
                            , { path = "old/index.html", html = "<p>Moved</p>", aliasOf = Just "content/posts/x.md" }
                            ]
                        , feeds =
                            [ { rss = "feed.xml"
                              , atom = "atom.xml"
                              , title = "Example"
                              , page = Nothing
                              , items =
                                    [ { documentId = "posts/hello-world"
                                      , url = "https://example.com/blog/posts/hello-world/"
                                      , title = "Hello"
                                      , summary = Nothing
                                      , html = "<p>Hello</p>"
                                      , date = Time.millisToPosix 1767225600000
                                      , updated = Time.millisToPosix 1767312000000
                                      }
                                    ]
                              }
                            ]
                        , sitemap =
                            [ { url = "https://example.com/blog/", lastModified = Just (Time.millisToPosix 1767312000000) }
                            , { url = "https://example.com/blog/about/", lastModified = Nothing }
                            ]
                        , diagnostics =
                            [ { severity = Error
                              , title = "Unresolved link"
                              , message = "posts/missing does not exist."
                              , sourcePath = Just "content/posts/hello-world.md"
                              , span = Just (span 7 3 20)
                              , hint = Just "Did you mean posts/hello-world?"
                              }
                            , { severity = Warning
                              , title = "Unused"
                              , message = "Nothing to see."
                              , sourcePath = Nothing
                              , span = Nothing
                              , hint = Nothing
                              }
                            ]
                        }
                in
                -- Compared as text because `==` on JSON values only walks the keys
                -- of the left side, so a field the encoder dropped would pass.
                Decode.decodeString Decode.value ProtocolFixtures.responseWithDiagnostic
                    |> Result.map (Encode.encode 0 >> Expect.equal (Encode.encode 0 (Protocol.encodeResponse response)))
                    |> Result.withDefault (Expect.fail "the fixture is not JSON")
        , test "sends a group feed's page as its path" <|
            \_ ->
                { site = { title = "Example", description = "", author = { name = "Ada", email = Nothing }, language = "en" }
                , pages = []
                , feeds = [ { rss = "tags/elm/feed.xml", atom = "tags/elm/atom.xml", title = "Example · Elm", page = Just "tags/elm/", items = [] } ]
                , sitemap = []
                , diagnostics = []
                }
                    |> Protocol.encodeResponse
                    |> Decode.decodeValue (Decode.field "feeds" (Decode.list (Decode.field "page" (Decode.nullable Decode.string))))
                    |> Expect.equal (Ok [ Just "tags/elm/" ])
        ]


versionTests : Test
versionTests =
    describe "the protocol version"
        [ test "is 10" <|
            \_ ->
                Protocol.protocolVersion
                    |> Expect.equal 10
        , test "answers a request of another version with the worker's version and nothing else" <|
            \_ ->
                ProtocolFixtures.minimalRequest
                    |> String.replace "\"protocolVersion\": 10" "\"protocolVersion\": 8"
                    |> Decode.decodeString Decode.value
                    |> Result.map (render >> Protocol.encodeResponse >> Decode.decodeValue responseSummary)
                    |> Expect.equal (Ok (Ok ( 10, [] )))
        , test "reports a request of this version that cannot be read as a bug in Sheaf" <|
            \_ ->
                Encode.object [ ( "protocolVersion", Encode.int 10 ), ( "documents", Encode.string "none" ) ]
                    |> render
                    |> .diagnostics
                    |> List.map (\diagnostic -> ( diagnostic.title, diagnostic.hint ))
                    |> Expect.equal
                        [ ( "BAD REQUEST", Just "This is a bug in Sheaf. Please report it at https://github.com/IanRamosC/elm-sheaf/issues with the command you ran." ) ]
        ]


render : Decode.Value -> Protocol.Response
render =
    Render.render (Sheaf.site { metadata = { title = "Example", description = "", author = { name = "", email = Nothing }, language = "en" }, routes = [], feeds = [], components = [] })


{-| The version and the titles of the diagnostics of an encoded response.
-}
responseSummary : Decode.Decoder ( Int, List String )
responseSummary =
    Decode.map2 Tuple.pair
        (Decode.field "protocolVersion" Decode.int)
        (Decode.field "diagnostics" (Decode.list (Decode.field "title" Decode.string)))
