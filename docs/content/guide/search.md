---
title: Search
section: Guides
order: 5
description: Add a search page to your site with Pagefind, which indexes the built site and searches it in the reader's browser.
---

Sheaf has no search of its own. [Pagefind](https://pagefind.app/) adds one
without a server: after the build it reads the pages in `dist/`, writes an
index and a search box next to them, and the search runs in the reader's
browser. This site's search page is built this way, and the same recipe is
built and searched in Sheaf's own tests.

Sheaf adds no JavaScript to your pages; you can link your own script files.
Search is one of those files, linked from one page, so every other page stays
without JavaScript.

## Install Pagefind

Add Pagefind to the site as a development dependency, at an exact version, so
every build indexes the same way:

```sh
bun add --dev --exact pagefind@1.6.0
```

## Build, then index

Pagefind reads the built pages, so it runs after the build, on `dist/`:

```sh
bun sheaf build
```

```sh
bunx pagefind --site dist
```

On a Mac with Apple Silicon this can fail with a `darwin-x64` error; see
[Troubleshooting](troubleshooting.md#pagefind-says-darwin-x64-isnt-supported).

It writes the index to `dist/pagefind/`, along with the search box's script
and stylesheet, `pagefind-ui.js` and `pagefind-ui.css`. These come from the
index's folder, not from `static/`: they match the index they read, and
nothing of Pagefind's is copied into your site.

`sheaf dev` doesn't run Pagefind, so the search page has no index while you
write. Build and index the site, then serve `dist/` to try it.

## Choose what's indexed

Pagefind indexes every page unless one of them has an element marked
`data-pagefind-body`. Then it indexes only the pages that have one, and only
what is inside it. Mark the main element of the pages worth finding, such as
posts:

```elm
main_ [ attribute "data-pagefind-body" "" ] document.body
```

The not-found page, the redirect pages Sheaf writes for `aliases`, and the
search page itself then stay out of the results.

## Start the search box

Save this file as `static/search.js`. It loads Pagefind's stylesheet and
script from the index's folder, and starts the search box in the element
with `id="search"`. Keep it at the root of `static/`: it finds the index
relative to its own address, one folder down in `pagefind/`.

```js
const bundle = new URL("pagefind/", import.meta.url);

function load(element) {
  return new Promise((resolve, reject) => {
    element.addEventListener("load", resolve);
    element.addEventListener("error", () =>
      reject(new Error(`Couldn't load ${element.src ?? element.href}`)),
    );
    document.head.append(element);
  });
}

const stylesheet = document.createElement("link");
stylesheet.rel = "stylesheet";
stylesheet.href = new URL("pagefind-ui.css", bundle).href;

const script = document.createElement("script");
script.src = new URL("pagefind-ui.js", bundle).href;

await Promise.all([load(stylesheet), load(script)]);

const element = document.querySelector("#search");
// The message for readers without JavaScript, or without an index.
element.replaceChildren();
new window.PagefindUI({ element, bundlePath: bundle.pathname });
```

### Why the index's path isn't written in

A site served under a path, such as `https://example.com/blog/`, has its
index at `/blog/pagefind/`, not `/pagefind/`. `search.js` has to load the
search box's files from there, and templates aren't given the base path to
write it in. But Sheaf writes the base path into the address of every file it
links, so `search.js` is loaded from `/blog/search.<hash>.js`, and
`import.meta.url`, its own address, says where the site lives. The files are
found from there, so the same file works at the root of a domain and under
any path. Passing that folder to Pagefind as `bundlePath` then only says
explicitly where the index is.

## Link it from one page

Give the search page a route, and link `search.js` as a module from its head
with `Head.script`. In the starter, add the page to `src/Theme/Pages.elm`, next
to the other templates, so it has the site's header, footer and stylesheet:

```elm
{-| The search page, at `/search/`.
-}
search : Sheaf.Metadata -> Page
search site =
    Layout.view site
        { title = titled site "Search"
        , description = "Search " ++ site.title ++ "."
        , head =
            [ Head.script
                { src = "/search.js"
                , loading = Head.Module
                , crossOrigin = Nothing
                , data = []
                }
            ]
        , body =
            [ h1 [] [ text "Search" ]
            , div [ id "search", class "search" ]
                [ p []
                    [ text "Search needs JavaScript. Without it, "
                    , a [ siteHref "/archive/" ] [ text "every post is listed in the archive" ]
                    , text "."
                    ]
                ]
            ]
        }
```

Add `search` to the module's `exposing` list, and `id` to its import of
`Sheaf.Html.Attributes`. A site made with `Blog.site` has its routes built
for it, so add the page's route after them with `Sheaf.withRoutes`. In
`src/Site.elm`, import `Sheaf.Route as Route`, and pipe the site into it after
the closing brace of `Blog.site`'s configuration:

```elm
        , components = [ Components.callout ]
        }
        |> Sheaf.withRoutes [ Route.single "/search/" (Pages.search metadata) ]
```

A site made with `Sheaf.site` lists `Route.single "/search/" search` with its
other routes instead. Only this page links a script.

In the starter, every page's `main_` element is in `src/Theme/Layout.elm`.
Marking it there with `data-pagefind-body` indexes every page, this one
included.

What's inside `#search` is what a reader sees without JavaScript, or before
the site is indexed: `search.js` replaces it with the search box. Link to a
page that lists your posts, such as the starter's `/archive/`, so the page is
still useful without it. Sheaf doesn't check links written with `siteHref`,
so make sure the page you link exists.

Pagefind's stylesheet colours the search box for a white page. On a site with
a dark colour scheme, set its variables from your own colours on the
element the box lives in, so they win over Pagefind's. Here `--accent`,
`--text`, `--bg`, `--muted`, `--surface` and `--sans` are the starter's
tokens, which change with the colour scheme:

```css
.search {
  --pagefind-ui-primary: var(--accent);
  --pagefind-ui-text: var(--text);
  --pagefind-ui-background: var(--bg);
  --pagefind-ui-border: var(--muted);
  --pagefind-ui-tag: var(--surface);
  --pagefind-ui-font: var(--sans);
}
```

## Index in the deploy workflow

The index is built from `dist/`, so it is built again on every deploy. In the
starter's `.github/workflows/deploy.yml`, add a step after the one that runs
`sheaf build`:

```yaml
      - run: bunx pagefind --site dist
```

`bun install` in the workflow installs the version your `package.json` pins.
