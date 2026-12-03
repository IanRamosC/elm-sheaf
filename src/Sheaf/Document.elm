module Sheaf.Document exposing (Document, Heading, Neighbour, readingTime)

{-| A document of a collection, as an item template receives it.

@docs Document, Heading, Neighbour, readingTime

-}

import Sheaf.Date exposing (Date)
import Sheaf.Html exposing (Html)
import Sheaf.Image exposing (Image)
import Sheaf.Ref exposing (Ref)


{-| One Markdown file.

  - `ref` links to it with [`Sheaf.link`](Sheaf#link).
  - `slug` is the last part of its URL.
  - `date` comes from the `date` frontmatter key or the file name.
  - `updated` comes from the `updated` frontmatter key, or is `date` when there
    is none.
  - `meta` is its frontmatter, decoded by its collection.
  - `image` comes from the `image` frontmatter key; see
    [`Sheaf.Image`](Sheaf-Image).
  - `headings` are the headings of its body, in order, then those of
    its footnotes; see [`Heading`](#Heading).
  - `wordCount` is the number of words in its body, code included; its
    frontmatter, URLs and image descriptions are not counted. See
    [`readingTime`](#readingTime).
  - `previous` and `next` are the documents before and after it in its
    collection's reading order; see [`Neighbour`](#Neighbour).
  - `body` is its Markdown, rendered, with links to other documents resolved.
  - `excerpt` is the start of its body, up to a line holding only `::more`,
    or `Nothing` when it has none. It is meant for other pages, such as a
    listing, so its headings have no `id` or link to themselves, and its
    footnote references are numbers without a link.

-}
type alias Document meta =
    { ref : Ref
    , slug : String
    , date : Maybe Date
    , updated : Maybe Date
    , meta : meta
    , image : Maybe Image
    , headings : List Heading
    , wordCount : Int
    , previous : Maybe (Neighbour meta)
    , next : Maybe (Neighbour meta)
    , body : List Html
    , excerpt : Maybe (List Html)
    }


{-| A heading of a document's body, for a table of contents.

`depth` is 1 for `#` to 6 for `######`, and `id` is the heading's `id` in the
rendered body, so `"#" ++ id` links to it. `text` is its plain text: markup is
dropped, inline code is kept as text, and images and footnote references are
left out.

A footnote's headings come after the body's, in the order the footnotes are
rendered, and an unreferenced footnote's headings are left out.

Every heading is listed, including those inside components, blockquotes and
lists, so a table of contents keeps the depths it wants:

    tableOfContents : List Heading -> Html
    tableOfContents headings =
        headings
            |> List.filter (\heading -> (heading.depth == 2 || heading.depth == 3) && heading.id /= "")
            |> List.map (\heading -> li [] [ a [ href ("#" ++ heading.id) ] [ text heading.text ] ])
            |> ul []

A heading with no letters or digits, such as `## !!!`, has an empty `id`, and
no link to itself on the page, so the table of contents leaves it out.

-}
type alias Heading =
    { depth : Int
    , id : String
    , text : String
    }


{-| A document without its body: the one before or after another, or one of a
whole collection given to [`Route.eachItemIn`](Sheaf-Route#eachItemIn).

For `previous` and `next`, a collection is read oldest to newest, by date, so
`previous` is the older document and `next` the newer one. A collection given
[`Collection.orderedBy`](Sheaf-Collection#orderedBy) is read from the lowest
number to the highest. The first document has no `previous`, and the last no
`next`.

When a collection is read by date and any of its published documents has no
date, there is no order to follow, and every document's `previous` and `next`
are `Nothing`. This is not a problem: a collection of pages usually has no
dates.

Only published documents are neighbors, so drafts are neighbors only in a
build that includes them.

    case document.previous of
        Just older ->
            Sheaf.link older.ref [ text ("← " ++ older.meta.title) ]

        Nothing ->
            text ""

-}
type alias Neighbour meta =
    { ref : Ref
    , slug : String
    , date : Maybe Date
    , meta : meta
    }


{-| How many minutes a document takes to read, at 200 words a minute, rounded
up, and at least 1:

    text (String.fromInt (Document.readingTime document) ++ " min read")

For another rate, divide [`wordCount`](#Document) yourself.

-}
readingTime : Document meta -> Int
readingTime document =
    max 1 ((document.wordCount + wordsPerMinute - 1) // wordsPerMinute)


wordsPerMinute : Int
wordsPerMinute =
    200
