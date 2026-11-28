module Sheaf.Internal.Utf16 exposing (isOneUnit)

{-| Reading strings by character without being misled by a lone surrogate.

@docs isOneUnit

-}


{-| Whether a character is a single UTF-16 unit, as every ASCII character is.

`String.all`, `String.any` and `String.toList` read from the end and join a
lone low surrogate to the unit before it, into one `Char` whose code is that
unit's. A test such as `Char.isAlpha` would then accept `'a'` followed by a
lone surrogate as if it were `'a'`; this one does not.

-}
isOneUnit : Char -> Bool
isOneUnit char =
    String.length (String.fromChar char) == 1
