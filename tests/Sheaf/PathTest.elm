module Sheaf.PathTest exposing (suite)

import Expect
import Sheaf.Internal.Path as Path
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "Sheaf.Internal.Path"
        [ encodeSegmentsTests
        , resolveTests
        , percentDecodeTests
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


percentDecodeTests : Test
percentDecodeTests =
    describe "percentDecode"
        [ test "decodes escapes in either case and keeps the rest" <|
            \_ ->
                Path.percentDecode "/tags/c%2B%2b/a b"
                    |> Expect.equal (Just "/tags/c++/a b")
        , test "decodes the bytes of a UTF-8 character" <|
            \_ ->
                ( Path.percentDecode "caf%C3%A9", Path.percentDecode "%F0%9F%8C%BF" )
                    |> Expect.equal ( Just "café", Just "🌿" )
        , test "a string without escapes is itself" <|
            \_ ->
                Path.percentDecode "/日本/"
                    |> Expect.equal (Just "/日本/")
        , test "a % without two hex digits does not decode" <|
            \_ ->
                ( Path.percentDecode "100%", Path.percentDecode "%zz", Path.percentDecode "%4" )
                    |> Expect.equal ( Nothing, Nothing, Nothing )
        , test "bytes that are not UTF-8 do not decode" <|
            \_ ->
                ( Path.percentDecode "%C3", Path.percentDecode "%E9", Path.percentDecode "%C0%AF" )
                    |> Expect.equal ( Nothing, Nothing, Nothing )
        , test "an encoded surrogate does not decode" <|
            \_ ->
                Path.percentDecode "%ED%A0%80"
                    |> Expect.equal Nothing
        ]


loneSurrogate : String
loneSurrogate =
    String.fromChar (Char.fromCode 0xDC00)
