# My blog

A blog built with [Sheaf](https://github.com/IanRamosC/elm-sheaf): posts in
Markdown, templates in Elm, and plain HTML and CSS as the result.

## Commands

```sh
bun install          # once, after cloning
bun run dev        # serve the site with drafts, rebuilding as you save
bun run build      # write the published site to dist/
bun run check      # check everything without writing the site
```

With the standalone `sheaf` binary, skip `bun install` and run `sheaf` directly:
`sheaf dev`, `sheaf build` and `sheaf check`. The binary uses the Elm 0.19.3
on your `PATH`.

## Where things are

- `content/posts/` holds the posts and `content/pages/` the other pages, such
  as `about.md`.
- `src/Site.elm` holds the site's title, author and frontmatter; the templates
  are in `src/Theme/`.
- `static/` is copied into the site as it is. `static/style.css` is the only
  stylesheet. `static/favicon.svg` is Sheaf's logo: replace it with your own
  icon.
- `sheaf.json` holds the address of the site, `siteUrl`.

## Publishing

### GitHub Pages

In the repository's Settings → Pages, choose "GitHub Actions" as the source,
then push to `main`. The workflow in `.github/workflows/deploy.yml` builds the
site with the address GitHub gives it, so `siteUrl` needn't match. (A site made
with `sheaf init --local` has no workflow, because it can't install the
unpublished packages on a host.)

### Netlify and Cloudflare Pages

Use the build command `bun sheaf build --site-url <your URL>` and the output
directory `dist`.

## Licence

This starter is offered under the 0BSD licence: use it however you like, with
no notice required. Your site and everything you write in it are yours. The
exception is `static/favicon.svg`, which is Sheaf's logo and not part of the
grant.
