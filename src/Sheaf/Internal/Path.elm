module Sheaf.Internal.Path exposing (join, resolve, folderOf, isSitePath, hasScheme, dropLeadingSlash, dropTrailingSlash, encodeSegments, percentDecode)

{-| URL paths, shared by the renderer and the parts of a page that hold a path.

@docs join, resolve, folderOf, isSitePath, hasScheme, dropLeadingSlash, dropTrailingSlash, encodeSegments, percentDecode

-}

import Sheaf.Internal.Utf16 as Utf16


{-| Join two URL paths without doubling the slash between them.

    join "/blog/" "/posts/a/" == "/blog/posts/a/"

-}
join : String -> String -> String
join base path =
    dropTrailingSlash base ++ "/" ++ dropLeadingSlash path


{-| The path that `reference` points to from the page at `base`, as a
browser finds it: `reference` is a path, a query or a fragment, with no
scheme or host, and `base` is a path from the root with neither.

    resolve "/blog/posts/a/" "../b/" == "/blog/posts/b/"

-}
resolve : String -> String -> String
resolve base reference =
    if String.startsWith "/" reference then
        withoutDotSegments reference

    else if String.startsWith "#" reference || String.startsWith "?" reference || reference == "" then
        base ++ reference

    else
        withoutDotSegments (folderOf base ++ reference)


{-| Everything up to the last `/`, which a relative path is joined to.
-}
folderOf : String -> String
folderOf path =
    case List.reverse (String.indexes "/" path) of
        last :: _ ->
            String.left (last + 1) path

        [] ->
            "/"


{-| The URL with its `.` and `..` segments applied, as in RFC 3986 §5.2.4.
A `..` at the root stays at the root. The query and fragment are left as they
are, because they may contain anything.
-}
withoutDotSegments : String -> String
withoutDotSegments url =
    let
        pathEnd : Int
        pathEnd =
            List.minimum (String.indexes "?" url ++ String.indexes "#" url)
                |> Maybe.withDefault (String.length url)

        segments : List String
        segments =
            String.split "/" (dropLeadingSlash (String.left pathEnd url))

        keep : String -> List String -> List String
        keep segment kept =
            case segment of
                "." ->
                    kept

                ".." ->
                    List.drop 1 kept

                _ ->
                    segment :: kept

        -- A path ending in `.` or `..` names a folder, so it keeps its slash.
        trailing : List String
        trailing =
            case List.head (List.reverse segments) of
                Just "." ->
                    [ "" ]

                Just ".." ->
                    [ "" ]

                _ ->
                    []
    in
    "/" ++ String.join "/" (List.reverse (List.foldl keep [] segments) ++ trailing) ++ String.dropLeft pathEnd url


{-| Whether a path is written from the root of the site, so that it can get
the base path in front. A browser reads `//` as the start of another host.
-}
isSitePath : String -> Bool
isSitePath path =
    String.startsWith "/" path && not (String.startsWith "//" path)


{-| Whether the URL starts with a scheme, such as `https:` or `mailto:`.
-}
hasScheme : String -> Bool
hasScheme url =
    case String.split ":" url of
        scheme :: _ :: _ ->
            case String.uncons scheme of
                Just ( first, rest ) ->
                    Utf16.isOneUnit first && Char.isAlpha first && String.all (\c -> Utf16.isOneUnit c && (Char.isAlphaNum c || c == '+' || c == '.' || c == '-')) rest

                Nothing ->
                    False

        _ ->
            False


{-| The path without a `/` at its start, if it has one.
-}
dropLeadingSlash : String -> String
dropLeadingSlash path =
    if String.startsWith "/" path then
        String.dropLeft 1 path

    else
        path


{-| The path without a `/` at its end, if it has one.
-}
dropTrailingSlash : String -> String
dropTrailingSlash path =
    if String.endsWith "/" path then
        String.dropRight 1 path

    else
        path


{-| A path written as a URL: each character a URL cannot hold as it is, such
as a space, becomes `%` and its code in hexadecimal. Characters outside ASCII
are kept, which HTML allows in a link.

    encodeSegments "my theme/a.css" == "my%20theme/a.css"

-}
encodeSegments : String -> String
encodeSegments path =
    path
        |> String.split "/"
        |> List.map (String.concat << List.map encodeChar << String.toList)
        |> String.join "/"


{-| `String.toList` reads a lone low surrogate together with the UTF-16 unit
before it, as one `Char` whose code is that unit's, so only that first unit is
encoded and the surrogate after it is kept, like any character outside ASCII.
A string that starts with one never ends `String.toList`, which is one reason
the host rejects frontmatter with an unpaired surrogate before it reaches Elm.
-}
encodeChar : Char -> String
encodeChar char =
    let
        code : Int
        code =
            Char.toCode char

        written : String
        written =
            String.fromChar char
    in
    if code <= 0x20 || code == 0x7F || String.contains (String.left 1 written) "\"#%<>?[\\]^`{|}" then
        "%" ++ hexDigit (code // 16) ++ hexDigit (modBy 16 code) ++ String.dropLeft 1 written

    else
        written


hexDigit : Int -> String
hexDigit digit =
    String.slice digit (digit + 1) "0123456789ABCDEF"


{-| The text a URL's escapes stand for, as a browser reads them: each `%` and
two hex digits is a byte, and the bytes in a row are UTF-8. A `%` without two
hex digits, or bytes that are not UTF-8, make it undecodable.

    percentDecode "caf%C3%A9" == Just "café"

-}
percentDecode : String -> Maybe String
percentDecode url =
    case String.split "%" url of
        first :: escaped ->
            decodeEscapes escaped { text = first, bytes = [] }

        [] ->
            Just url


{-| Each part after a `%` starts with the two hex digits of a byte. The bytes
of escapes in a row are decoded together, since a character may take several.
-}
decodeEscapes : List String -> { text : String, bytes : List Int } -> Maybe String
decodeEscapes parts decoded =
    case parts of
        [] ->
            Maybe.map (\chars -> decoded.text ++ chars) (fromUtf8 (List.reverse decoded.bytes))

        part :: rest ->
            hexByte (String.left 2 part)
                |> Maybe.andThen
                    (\byte ->
                        let
                            after : String
                            after =
                                String.dropLeft 2 part
                        in
                        if String.isEmpty after then
                            decodeEscapes rest { decoded | bytes = byte :: decoded.bytes }

                        else
                            fromUtf8 (List.reverse (byte :: decoded.bytes))
                                |> Maybe.andThen (\chars -> decodeEscapes rest { text = decoded.text ++ chars ++ after, bytes = [] })
                    )


hexByte : String -> Maybe Int
hexByte digits =
    case List.map hexValue (String.toList digits) of
        [ Just high, Just low ] ->
            Just (high * 16 + low)

        _ ->
            Nothing


hexValue : Char -> Maybe Int
hexValue char =
    let
        code : Int
        code =
            Char.toCode (Char.toLower char)
    in
    if Char.isDigit char then
        Just (code - Char.toCode '0')

    else if code >= Char.toCode 'a' && code <= Char.toCode 'f' then
        Just (code - Char.toCode 'a' + 10)

    else
        Nothing


{-| The text of UTF-8 bytes, if they are UTF-8: no stray continuation byte,
no character written in more bytes than it needs, and no surrogate.
-}
fromUtf8 : List Int -> Maybe String
fromUtf8 bytes =
    case bytes of
        [] ->
            Just ""

        first :: rest ->
            let
                ( length, initial, smallest ) =
                    if first < 0x80 then
                        ( 0, first, 0 )

                    else if first >= 0xC0 && first < 0xE0 then
                        ( 1, first - 0xC0, 0x80 )

                    else if first >= 0xE0 && first < 0xF0 then
                        ( 2, first - 0xE0, 0x0800 )

                    else if first >= 0xF0 && first < 0xF8 then
                        ( 3, first - 0xF0, 0x00010000 )

                    else
                        ( -1, 0, 0 )

                continuation : List Int
                continuation =
                    List.take length rest

                code : Int
                code =
                    List.foldl (\byte sum -> sum * 64 + byte - 0x80) initial continuation
            in
            if
                length
                    < 0
                    || List.length continuation
                    /= length
                    || List.any (\byte -> byte < 0x80 || byte >= 0xC0) continuation
                    || code
                    < smallest
                    || code
                    > 0x0010FFFF
                    || (code >= 0xD800 && code <= 0xDFFF)
            then
                Nothing

            else
                Maybe.map (String.cons (Char.fromCode code)) (fromUtf8 (List.drop length rest))
