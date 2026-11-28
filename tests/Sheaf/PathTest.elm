module Sheaf.PathTest exposing (suite)

import Expect
import Sheaf.Internal.Path as Path
import Test exposing (Test, describe, test)


suite : Test
suite =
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


loneSurrogate : String
loneSurrogate =
    String.fromChar (Char.fromCode 0xDC00)
