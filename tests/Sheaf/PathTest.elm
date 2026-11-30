module Sheaf.PathTest exposing (suite)

import Expect
import Sheaf.Internal.Path as Path
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "Sheaf.Internal.Path"
        [ encodeSegmentsTests
        , resolveTests
        ]


encodeSegmentsTests : Test
encodeSegmentsTests =
    describe "encodeSegments"
        [ test "encodes what a URL cannot hold and keeps the slashes" <|
            \_ ->
                Path.encodeSegments "my theme/a#1.css"
                    |> Expect.equal "my%20theme/a%231.css"
        , test "keeps characters outside ASCII" <|
            \_ ->
                Path.encodeSegments "tags/日本/🌿"
                    |> Expect.equal "tags/日本/🌿"
        , test "encodes a quote followed by a lone low surrogate and keeps the surrogate" <|
            \_ ->
                Path.encodeSegments ("\"" ++ loneSurrogate ++ "a")
                    |> Expect.equal ("%22" ++ loneSurrogate ++ "a")
        ]


resolveTests : Test
resolveTests =
    let
        from : String -> String
        from =
            Path.resolve "/blog/posts/hello/"
    in
    describe "resolve"
        [ test "a path goes into the base's folder" <|
            \_ ->
                from "a.pdf"
                    |> Expect.equal "/blog/posts/hello/a.pdf"
        , test "dot segments are applied, keeping the query and fragment" <|
            \_ ->
                from "./a/../b.pdf?x=../1#p/../2"
                    |> Expect.equal "/blog/posts/hello/b.pdf?x=../1#p/../2"
        , test "a parent folder" <|
            \_ ->
                from "../archive/"
                    |> Expect.equal "/blog/posts/archive/"
        , test "a path ending in .. names a folder" <|
            \_ ->
                from "../.."
                    |> Expect.equal "/blog/"
        , test ".. never climbs above the root" <|
            \_ ->
                from "../../../../x/"
                    |> Expect.equal "/x/"
        , test "a fragment or query alone stays on the base" <|
            \_ ->
                ( from "#setup", from "?page=2", from "" )
                    |> Expect.equal ( "/blog/posts/hello/#setup", "/blog/posts/hello/?page=2", "/blog/posts/hello/" )
        , test "a base that is a file resolves from its folder" <|
            \_ ->
                Path.resolve "/blog/feed.xml" "about/"
                    |> Expect.equal "/blog/about/"
        , test "a path from the root replaces the base's" <|
            \_ ->
                from "/a/./b/../c"
                    |> Expect.equal "/a/c"
        ]


loneSurrogate : String
loneSurrogate =
    String.fromChar (Char.fromCode 0xDC00)
