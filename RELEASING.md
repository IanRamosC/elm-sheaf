# Releasing

Sheaf is two packages, released separately:

- the CLI, the npm package `elm-sheaf` in `cli/`, with a standalone binary for
  each system attached to a GitHub release. Pushing a tag `v<version>` releases
  it through `.github/workflows/release.yml`.
- the Elm package `ianramosc/elm-sheaf` at the root, published by hand with
  `elm publish`.

Their versions are independent. A CLI supports the versions of one major of
the Elm package, `SUPPORTED_MAJOR` in `cli/src/elm/package-version.ts`, from
the oldest that speaks its protocol, `OLDEST_ELM_PACKAGE`. `init` writes the
version in `ELM_PACKAGE_VERSION` in `cli/src/init/project-files.ts` into new
sites.

## Already in place

- [x] The repository is public. npm provenance, `elm publish` and the Elm
  package website all need that.
- [x] Private vulnerability reporting is on, which `SECURITY.md` relies on.
  `gh api repos/IanRamosC/elm-sheaf/private-vulnerability-reporting` prints
  `{"enabled":true}`.
- [x] Dependabot alerts are on.

## What the release workflow does

A tag `v*` starts these jobs, each after the ones before it:

1. `ci` runs the whole of `ci.yml`, and `tag-check` fails unless the tag is
   `v` followed by the version in `cli/package.json`, and that version doesn't
   end in `-dev`.
2. `binaries` runs `bun run build-binaries` on macOS, which writes the five
   binaries, Sheaf's `LICENSE` and `THIRD_PARTY_LICENSES` into `cli/out/`. It
   signs the two macOS binaries ad hoc and verifies the signatures, then
   writes `SHA256SUMS` over every file.
3. `intel-binary` runs `sheaf-darwin-x64 --version` on an Intel Mac. That
   binary is cross-compiled on Apple Silicon, so this is the first time the
   file the release ships is run.
4. `npm` publishes `cli/` with `npm publish --provenance --access public`,
   through npm's trusted publishing: it signs in with the workflow's OIDC
   token, so no npm token is stored anywhere. When npm already has the
   version, it skips the publish and says so in a notice.
5. `release` creates the GitHub release with every file in `cli/out/`, or
   replaces the files of a release an earlier run created.
6. `docs` and `packages` both follow `release`, and neither waits for the
   other. `docs` publishes the website from the tag. `packages` writes the
   Homebrew formula and the Scoop manifest from `SHA256SUMS` and pushes
   `Formula/sheaf.rb` to `IanRamosC/homebrew-tap` and `bucket/sheaf.json` to
   `IanRamosC/scoop-bucket`. A run that finds both files unchanged commits
   nothing.

npm comes before the GitHub release because npm never takes a version twice,
while a release can be made again.

Only `npm` can get an OIDC token (`id-token: write`), and only `release` can
write to the repository (`contents: write`). The other jobs only read, and
`intel-binary` has no permissions at all. `packages` writes to other
repositories, which the workflow's own token can't do, so it uses the
`PACKAGES_TOKEN` secret.

To rehearse a release before tagging, run `gh workflow run release.yml --ref
<branch>`, or "Run workflow" in the Actions tab: it runs `ci`, `binaries` and
`intel-binary`, checking the Intel binary against `cli/package.json`'s version,
and skips `tag-check`, `npm`, `release`, `packages` and `docs`. The `binaries`
job prints the formula and the manifest a release would push. To check the
formula end to end, install it from a local tap:

```sh
brew tap-new "$USER/local"
cp sheaf.rb "$(brew --repository "$USER/local")/Formula/sheaf.rb"
brew install "$USER/local/sheaf"
sheaf --version
```

The formula's download URLs point at a release, so `brew install` works only
once the release exists. Before that, `ruby -c sheaf.rb` checks its syntax.

## The first release, 1.0.0

Trusted publishing is set up in the settings of a package that already exists
on npm, so 1.0.0 goes to npm by hand, and the workflow does the rest.

1. In `CHANGELOG.md`, rename `## Unreleased` to `## [1.0.0] - <date>`.
2. Set `"version"` in `cli/package.json` to `1.0.0`, and `sheafVersion` in
   `docs/src/Docs/Layout.elm`, which the website's footer shows, to the same.
   `cli/test/docs-site.test.ts` fails while they differ.
3. Replace the pre-release path with the published one:
   - In `README.md` and `cli/README.md`, replace the "Quick start" line that
     says Sheaf isn't published (and, in `README.md`, the clone commands under
     it and the `[before-release]` reference) with:

     ```sh
     bunx elm-sheaf init my-blog
     cd my-blog
     bun install
     bun run dev
     ```

   - In `docs/content/pages/index.md`, replace the line above the install
     commands and the clone commands the same way.
   - In `docs/content/guide/getting-started.md`, remove "Before the first
     release", and promote "After 1.0": drop its heading and its first
     sentence, and raise the headings under it one level, so "Install Sheaf"
     and "Create a site" become `##`.
   - Remove or reword each line that links "Before the first release" or says
     Sheaf isn't published: `cli.md` (at the top and under `--local`),
     `deploying.md` ("Before the packages are published"), `api.md`, `faq.md`
     ("Is it ready for production?"), `why.md` ("Not 1.0 yet" and "Try it"),
     `stability.md` and `roadmap.md` ("Publish the packages").
   - Check that nothing is left:
     `grep -rni "before-the-first-release\|isn't published\|until 1.0" README.md cli/README.md docs/content`
     prints nothing.
4. Add the version badges to the badge row of `README.md`, with their
   references next to the others:

   ```markdown
   [![npm](https://img.shields.io/npm/v/elm-sheaf)][npm]
   [![Elm package](https://img.shields.io/elm-package/v/ianramosc/elm-sheaf)][elm-package]

   [npm]: https://www.npmjs.com/package/elm-sheaf
   [elm-package]: https://package.elm-lang.org/packages/ianramosc/elm-sheaf/1.0.0/
   ```

   elm-review's `Docs.UpToDateReadmeLinks` wants a package link in `README.md`
   to name the version in `elm.json`, not `latest`.

5. Merge into `main` and wait for CI to pass.
6. Publish the Elm package `1.0.0`, as [the Elm package](#the-elm-package)
   describes. Sites made by `init` depend on it, so it goes first.
7. Point the website's API reference at the published documentation: in
   `docs/content/guide/api.md`, link the modules to
   `https://package.elm-lang.org/packages/ianramosc/elm-sheaf/latest/` in
   place of elm-doc-preview, rewrite "Where to read it" to match, and merge
   into `main`. `docs.yml` publishes the website.
8. Tag the CLI, without pushing the tag yet, and publish it to npm from a
   clean checkout of the tag:

   ```sh
   git switch main
   git pull
   git tag v1.0.0
   git worktree add ../elm-sheaf-v1.0.0 v1.0.0
   cd ../elm-sheaf-v1.0.0/cli
   npm login
   npm publish --dry-run --access public    # check the file list
   npm publish --access public
   ```

   A publish from your machine carries no provenance. Later versions, which
   the workflow publishes, do.
9. On npmjs.com, open `elm-sheaf`'s settings and add a trusted publisher:
   GitHub Actions, organization or user `IanRamosC`, repository `elm-sheaf`,
   workflow file name `release.yml`, no environment. Then, under publishing
   access, require two-factor authentication and disallow tokens; trusted
   publishing still works.
10. Push the tag: `git push origin v1.0.0`. The workflow finds 1.0.0 on npm,
    skips it, and attaches the binaries to the release. Remove the worktree
    with `git worktree remove ../elm-sheaf-v1.0.0`.
11. Start the next version, as in step 6 of
    [Every later release](#every-later-release).
12. When the maintainer's blog, built with Sheaf, goes live, add it to
    `docs/content/pages/showcase.md` with its address and source, above "Add
    your site". Until then the Showcase lists only the documentation website.

From then on `bunx elm-sheaf init my-blog` makes a site that depends on the
published packages: `elm-sheaf` from npm and `ianramosc/elm-sheaf` from the
Elm package website. `--local` stays for working on Sheaf itself.

## Homebrew and Scoop

Before the first release that publishes them, set these up once. The release
workflow's `packages` job pushes to a tap and a bucket, which are repositories
of their own.

1. Create the public repository `IanRamosC/homebrew-tap` with a README, and
   `IanRamosC/scoop-bucket` with a README.
2. Create a fine-grained personal access token: resource owner `IanRamosC`,
   repository access "Only select repositories", those two, and the
   permission "Contents: Read and write" (read access to metadata is added
   automatically). Give it an expiry you're comfortable renewing.
3. In `IanRamosC/elm-sheaf`, under Settings, Secrets and variables, Actions,
   add the token as the secret `PACKAGES_TOKEN`.

When the token expires, make a new one and replace the secret. Until then,
`packages` fails with a message naming the secret when the secret is missing,
and with git's authentication error when the token has expired. The release and
the website are unaffected.

## Every later release

1. In `CHANGELOG.md`, rename `## Unreleased` to `## [<version>] - <date>`.
   Check the entries against the
   [Stability](docs/content/guide/stability.md) page: in a minor version, a new
   check is a warning unless the mistake it catches is already broken in the
   published site, and the Elm version doesn't change. List every new check,
   whether it's a warning or an error, and any change to the minimum Bun.
2. Set `"version"` in `cli/package.json` to the version, dropping `-dev`:
   `1.1.0-dev` becomes `1.1.0`. Set `sheafVersion` in
   `docs/src/Docs/Layout.elm` to the same.
3. Merge into `main` and wait for CI to pass.
4. Tag the merged commit and push the tag:

   ```sh
   git switch main
   git pull
   git tag v1.1.0
   git push origin v1.1.0
   ```

5. Watch the run with `gh run watch`, or in the Actions tab, until the release
   appears on the Releases page. The two jobs after it publish the website from
   the tag (`docs`) and update the Homebrew formula and the Scoop manifest
   (`packages`).
6. On `main`, set the version to the next one with `-dev`, such as
   `1.2.0-dev`, in both places, and open a new `## Unreleased` section in the
   changelog. While `main` carries a `-dev` version, `tag-check` refuses any
   tag pushed from it by mistake.

To run only `packages` again, take its job id from `gh run view <run-id>` and
run `gh run rerun <run-id> --job <job-id>`. Do it only for the latest tag: the
job writes the files of the tag it runs on, so re-running an older tag's job
rolls the formula and the manifest back to that version.

## The website

The website describes the latest release, not `main`: `release.yml` publishes
it from each tag, and nothing else publishes it on its own. A change to the
website merged into `main` goes live with the next release.

To publish a fix to the website before then, make a branch from the latest
tag, apply the fix there, and run the Docs workflow from the Actions tab with
that branch as its `ref`:

```sh
git switch --create docs/1.0 v1.0.0
git cherry-pick <the fix's commit on main>
git push origin docs/1.0
gh workflow run docs.yml --field ref=docs/1.0
```

The workflow refuses a `ref` whose `cli/package.json` has a `-dev` version, so
`main` itself can't be published by mistake. The same command with a tag, such
as `--field ref=v1.0.0`, publishes that release's website again.

## The Elm package

`elm publish` wants a tag that is exactly the version, `1.0.0` with no `v`,
and checks the documentation itself, so it is run by hand. A tag without the
`v` doesn't start the release workflow.

1. Check that every exposed value has its documentation:

   ```sh
   elm make --docs="${TMPDIR:-/tmp}/docs.json"
   ```

2. From the second version on, let Elm choose the version from the API
   changes, and see what changed:

   ```sh
   elm bump
   elm diff
   ```

   The first version has to be `1.0.0`, which `elm.json` already says.
3. If the protocol changed, raise `OLDEST_ELM_PACKAGE` in
   `cli/src/elm/package-version.ts` to the version of the Elm package that
   ships it, and raise `ELM_PACKAGE_VERSION` in
   `cli/src/init/project-files.ts` to the same version in the same commit: the
   CLI refuses an older package, so a new site pinned to one would fail its
   first build. `cli/test/elm/package-version.test.ts` fails if
   `OLDEST_ELM_PACKAGE` (or `SUPPORTED_MAJOR`) is raised without
   `ELM_PACKAGE_VERSION`. Publish the Elm package before tagging the CLI, and
   say in the changelog that sites must upgrade it. A new major version
   raises `SUPPORTED_MAJOR` and `ELM_PACKAGE_VERSION` too; say that sites must
   move to the new major.
4. Run `elm-review --fix` to move `README.md`'s package links to the new
   version. Commit `elm.json` and `README.md`, merge into `main`, then tag and
   publish from that commit:

   ```sh
   git tag 1.0.0
   git push origin 1.0.0
   elm publish
   ```

## A release that stopped halfway

Running the whole workflow again is always safe: `ci`, `tag-check`,
`binaries` and `intel-binary` only repeat their work, `npm` skips a version
npm already has, and `release` replaces the files of a release that exists.
Use "Re-run all jobs" in the Actions tab, or:

```sh
gh run rerun <run id>
```

"Re-run failed jobs" (`gh run rerun <run id> --failed`) also works within
seven days, while the `binaries` job's files are kept.

- **It failed before `npm`.** Nothing is published. If the fix needs a change
  to the code, delete the tag (`git push origin --delete v1.1.0` and
  `git tag --delete v1.1.0`), fix `main`, and tag again.
- **The first tagged run, `v1.0.0`, failed.** 1.0.0 is already on npm from
  the publish by hand, so never delete `v1.0.0` and tag another commit: the
  release would no longer match what npm has. When the fix is outside the
  repository, such as a setting on GitHub or npm, re-run the workflow.
  Otherwise fix `main` and release 1.0.1.
- **`npm` published, and `release` failed.** Re-run the workflow. The tag
  can't move, because npm already has that version from that commit.
- **`packages` failed because the secret is missing or the token expired.**
  Nothing else is affected. Fix the secret, as in
  [Homebrew and Scoop](#homebrew-and-scoop), and re-run only that job:
  `gh run rerun <run-id> --job <job-id>`, with the id from
  `gh run view <run-id>`. Run it only for the latest tag: re-running an older
  tag's job rolls the formula and the manifest back to that version.
- **`packages` failed because its code is wrong.** Download the release's
  checksums, write the files and push them by hand to the tap and the bucket,
  then fix the job on `main` for the next release. Run this from the
  repository's root:

  ```sh
  gh release download v1.1.0 --pattern SHA256SUMS
  cd cli
  bun scripts/package-manifests.ts v1.1.0 ../SHA256SUMS ../packages
  ```

  Copy `sheaf.rb` to `Formula/sheaf.rb` in the tap, and `sheaf.json` to
  `bucket/sheaf.json` in the bucket.
- **The published version is broken.** npm never takes a version twice:
  deprecate it with `npm deprecate elm-sheaf@<version> "<reason>"` and release
  the next patch version.
