module Sheaf.Internal.AbsoluteUrl exposing (Base, resolve)

{-| Making a URL written in a page absolute, as a browser does against the
page's own URL, for content shown away from the site, such as in a feed.

It follows `new URL(value, base)` for the URLs a page can hold: what it does
not need, such as a base with a query, it leaves out.

@docs Base, resolve

-}

import Sheaf.Internal.Path as Path


{-| The page a URL is written in: its origin, with no trailing slash, and its
path, which starts with `/`.
-}
type alias Base =
    { origin : String
    , path : String
    }


{-| The absolute URL that `reference` points to from `base`.

    resolve { origin = "https://example.com", path = "/blog/posts/a/" } "../b/"
        == "https://example.com/blog/posts/b/"

-}
resolve : Base -> String -> String
resolve base reference =
    if Path.hasScheme reference then
        reference

    else if String.startsWith "//" reference then
        schemeOf base.origin ++ ":" ++ reference

    else
        base.origin ++ Path.resolve base.path reference


schemeOf : String -> String
schemeOf origin =
    List.head (String.split ":" origin)
        |> Maybe.withDefault "https"
