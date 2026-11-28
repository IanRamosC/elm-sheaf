module Sheaf.DocumentTest exposing (suite)

import Expect
import Sheaf.Document as Document exposing (Document)
import Sheaf.Ref as Ref
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "Sheaf.Document"
        [ describe "readingTime"
            [ test "is at least a minute" <|
                \_ ->
                    List.map (withWords >> Document.readingTime) [ 0, 1, 200 ]
                        |> Expect.equal [ 1, 1, 1 ]
            , test "rounds up at 200 words a minute" <|
                \_ ->
                    List.map (withWords >> Document.readingTime) [ 201, 1000 ]
                        |> Expect.equal [ 2, 5 ]
            ]
        ]


withWords : Int -> Document ()
withWords wordCount =
    { ref = Ref.fromId "posts/a"
    , slug = "a"
    , date = Nothing
    , updated = Nothing
    , meta = ()
    , image = Nothing
    , headings = []
    , wordCount = wordCount
    , previous = Nothing
    , next = Nothing
    , body = []
    , excerpt = Nothing
    }
