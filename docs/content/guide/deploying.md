---
title: Deploying
section: Guides
order: 4
description: How to build the site and put it on any host that serves static files.
---

`sheaf build` writes the whole site to `dist/`: HTML, CSS, images, feeds and
`sitemap.xml`, and nothing that needs a server. Sheaf adds no JavaScript to
your pages; you can link your own script files. Any host that serves static
files can serve it. Drafts and future-dated documents are
never in `dist/`.

## Before the packages are published

Sheaf isn't published yet, so a build server can't install a site made with
`sheaf init --local`: see
[Before the first release](getting-started.md#before-the-first-release). Build
on your machine and upload `dist/` with your host's own tools:

```sh
bun sheaf build --site-url https://example.com/
```

The rest of this page describes how a site deploys once `bun install` works on
the host.

## Choosing the address

Feeds, the sitemap, canonical URLs and link previews need the site's full
address, which is `siteUrl` in `sheaf.json`. `--site-url` replaces it for one
build, so the address can come from the host instead of the file (see
[Configuration](configuration.md#siteurl)). A site served under a path, such as
`https://example.com/blog/`, is built for that path.

## GitHub Pages

The starter includes `.github/workflows/deploy.yml`. It runs on every push to
`main`, and from the Actions tab, and does the following:

1. installs the newest Bun and runs `bun install`;
2. asks GitHub for the site's address with `actions/configure-pages`;
3. runs `bun sheaf build --site-url "<that address>/"`;
4. uploads `dist/`, hidden files included, so `static/.well-known/` survives;
5. deploys it with `actions/deploy-pages`.

To turn it on, open the repository's Settings, then Pages, and choose "GitHub
Actions" as the source. Push to `main`. Because the workflow passes GitHub's
address to `--site-url`, the site works at `https://<user>.github.io/<repository>/`
without changing `sheaf.json`; set `siteUrl` anyway, for the builds you run
yourself.

GitHub Pages serves `404.html` for addresses with no page.

## Vercel

Vercel builds the site and serves `dist/`. These settings are for a Sheaf site
in its own Vercel project; the last part covers serving one under a path of
another project. Vercel's settings change, so each one below links the page it
was checked against.

### A site at its own domain

In the project's Settings, under Build and Deployment, choose the "Other"
framework preset, then turn on Override for these two fields
([Vercel: configuring a build](https://vercel.com/docs/builds/configure-a-build)):

- Build Command: `bun sheaf build --site-url "https://$VERCEL_PROJECT_PRODUCTION_URL/"`
- Output Directory: `dist`

`VERCEL_PROJECT_PRODUCTION_URL` is the project's production domain, without
`https://`, so the command adds the scheme. It is set in preview deployments
too, so their canonical URLs and feeds point at production
([Vercel: system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)).
The variable exists only when "Enable access to System Environment Variables"
is checked under the project's Environment Variables settings (the same page).
It picks the shortest production domain; if your site has several, write the
address you want instead of the variable.

Add `vercel.json` at the root of the site:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "trailingSlash": true
}
```

With `trailingSlash: true`, Vercel answers `/about` with a 308 redirect to
`/about/`, the address Sheaf writes into links, feeds and the sitemap. Paths
with a file extension don't redirect
([Vercel: `trailingSlash`](https://vercel.com/docs/project-configuration/vercel-json#trailingslash)).

**The Bun version.** Vercel finds `bun.lock` and installs with "Bun 1", without
saying which release. Sheaf needs 1.4.5 or newer, so read the Bun version in
the first build's log. If it's older, Vercel's guide pins Bun for the install
step by running a release through `bunx`, and the build command, which runs
with the container's Bun, needs the same prefix
([Vercel: package managers](https://vercel.com/docs/package-managers#pinning-a-bun-version)):

- Install Command: `bunx bun@1.4.5 install`
- Build Command: `bunx bun@1.4.5 sheaf build --site-url "https://$VERCEL_PROJECT_PRODUCTION_URL/"`

The `bunVersion` property in `vercel.json` isn't the setting you need: it
chooses the Bun that runs Vercel Functions, and a Sheaf site has none. This
pinned build command hasn't been tested on Vercel, so check that the log
shows the version you asked for.

**The 404 page.** Vercel serves `404.html` from the root of the output
directory, with a 404 status, for any address with no page, and needs no
configuration ([Vercel: custom 404 page](https://vercel.com/kb/guide/custom-404-page)).
Sheaf writes it as `dist/404.html`.

### A site under a path of another project

To serve the site at `https://example.com/blog/` while `example.com` is a
different Vercel project, make the blog its own project as above, with the
address of the path in the build command:

```sh
bun sheaf build --site-url https://example.com/blog/
```

`--site-url` is enough: the path in it is the base path, so every link, feed
and sitemap entry carries `/blog/`. (`siteUrl` in `sheaf.json` does the same.)
Then, in the project that owns `example.com`, rewrite `/blog` to the blog
project's own address, here `my-blog.vercel.app`, leaving the prefix off
([Vercel: rewrites](https://vercel.com/docs/project-configuration/vercel-json#rewrites)):

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "rewrites": [
    { "source": "/blog", "destination": "https://my-blog.vercel.app/" },
    { "source": "/blog/:path*", "destination": "https://my-blog.vercel.app/:path*" }
  ]
}
```

The prefix comes off because `dist/` holds the site from its root, so
`/blog/about/` is the file `about/index.html` of the blog project. Don't use
`$VERCEL_PROJECT_PRODUCTION_URL` in this build command: it is the blog
project's domain, and the build needs the address readers see.

One thing can't be checked without deploying: whether the blog
project's `trailingSlash` redirect keeps the `/blog/` prefix when it sits
behind the rewrite. The blog project sees `/about` and may answer with a
redirect to `/about/` that drops `/blog`. Sheaf's own links all end in a slash,
so only an address typed by hand is affected. To check, once deployed:

```sh
curl -sI https://example.com/blog/about | grep -i '^location'
```

It should print `location: /blog/about/`. If it prints `/about/` or the blog
project's address, remove `trailingSlash` from the blog project. An untested
alternative is to set `trailingSlash: true` in the project that owns
`example.com` too, so that it redirects `/blog/about` before the rewrite runs.
Also check that `curl -sI https://example.com/blog/no-such-page` answers
`404`.

## Netlify

- Build command and publish directory, in the site's settings or in
  `netlify.toml`: `bun install && bun sheaf build --site-url "$URL/"` and
  `dist`. `URL` is the site's main address, with its scheme, and `DEPLOY_PRIME_URL` is the
  address of the current deploy ([Netlify: environment variables](https://docs.netlify.com/configure-builds/environment-variables/)).
  The command installs explicitly because Netlify's page names only a
  `bun.lockb` lockfile for installing on its own, and Sheaf writes `bun.lock`.
- Bun: `BUN_VERSION` sets the release. Set it to 1.4.5 or newer
  ([Netlify: manage dependencies](https://docs.netlify.com/build/configure-builds/manage-dependencies/)).
- 404: a `404.html` in the published site is shown for failed paths with no
  redirect rule ([Netlify: redirect options](https://docs.netlify.com/manage/routing/redirects/redirect-options/)).

## Cloudflare Pages

- Build command and output directory, in the project's build configuration:
  `bun sheaf build --site-url "$CF_PAGES_URL/"` and `dist`. `CF_PAGES_URL` is
  the address of the current deployment ([Cloudflare: build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)),
  which is not your custom domain; for that, write the address.
- Bun: the build image has Bun, 1.4.4 at the time of writing, which is older
  than Sheaf needs. Set the environment variable `BUN_VERSION` to 1.4.5 or
  newer under Settings, Variables and Secrets
  ([Cloudflare: build image](https://developers.cloudflare.com/pages/configuration/build-image/)).
- 404: Pages serves the closest `404.html`, so the one at the root of `dist/`
  applies everywhere. With a `404.html` at the root, it doesn't fall back to
  `index.html` ([Cloudflare: serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)).

## Caching

Files whose names carry a hash of their contents, the image variants in
`_sheaf/images/`, the stylesheets such as `style.<hash>.css` and the scripts
such as `app.<hash>.js`, never change under the same name, so a server can send them with a long cache lifetime:

```text
Cache-Control: public, max-age=31536000, immutable
```

Everything else, pages and feeds included, is replaced under the same name by
the next build, so it should be revalidated.
