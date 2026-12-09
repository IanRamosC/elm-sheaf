import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type Config, parseConfig } from "./config/config";
import type { SourceDocument } from "./content/document";
import {
  type ContentFiles,
  isErrno,
  listContentFiles,
  listFiles,
} from "./content/files";
import {
  type BuildMode,
  loadContent,
  readCollectionNames,
  readContentFiles,
} from "./content/load";
import { slugTable } from "./content/slug";
import type { Diagnostic } from "./diagnostics/diagnostic";
import { compileElm, findElm } from "./elm/compile";
import { generateElm } from "./elm/generate";
import { assignValueNames } from "./elm/names";
import { checkElmPackage, type ElmPackage } from "./elm/package-version";
import {
  encodeRequest,
  type ParsedDocument,
  type Response,
} from "./elm/protocol";
import { runElm } from "./elm/run";
import { staticClashes } from "./emit/clashes";
import { atomFeed, feedUrls, rssFeed } from "./emit/feeds";
import { fingerprintedCopies, standIns } from "./emit/fingerprint";
import { providesRobots, robotsTxt } from "./emit/robots";
import { sitemapXml } from "./emit/sitemap";
import { listStaticFiles } from "./emit/static";
import { type OutputFile, writeGenerated, writeSite } from "./emit/write";
import { loadHighlightCache, saveHighlightCache } from "./highlight/cache";
import {
  createCodeHighlighter,
  highlightCode,
  languagesIn,
} from "./highlight/highlight";
import { loadSiteHighlight, type SiteHighlight } from "./highlight/site";
import { imageOutputs } from "./images/emit";
import {
  type ImageFile,
  pruneImageCache,
  resolveImages,
} from "./images/resolve";
import { checkLinks, LinkTargets } from "./markdown/links";
import { type ParsePool, parseAll } from "./markdown/pool";
import { err, ok, type Recovered, type Result } from "./result";
import type { Timings } from "./timings";

export type BuildOptions = {
  mode: BuildMode;
  /** Decides which dated documents are not yet published. */
  now: Date;
  /** The absolute folder the site is written to; `undefined` is `sheaf check`, which writes no site. */
  output: string | undefined;
  /** Whether Elm compiles with `--optimize`, which rejects `Debug` calls. */
  optimize: boolean;
  /** Replaces the `siteUrl` of `sheaf.json`. */
  siteUrl?: string;
  /** Receives what the Elm worker logs, as it logs it. */
  log: (line: string) => void;
  /** Receives the duration of each stage as it ends. */
  timings?: Timings;
  /** When and how Markdown is parsed on several cores, if not as suits the machine. */
  parsePool?: ParsePool;
};

export type BuildSuccess = {
  /** The pages Elm rendered, not counting redirects. */
  pages: number;
  redirects: number;
  warnings: Diagnostic[];
};

/**
 * Runs the pipeline in order. Reading the config, checking `elm.json` and
 * loading the content end the build when they find errors, since the stages
 * after them can't trust what they made. Every later stage runs whatever the
 * others found, and the build fails at the end if any found an error, so one
 * run shows all the problems. `check` compiles with `--optimize` like
 * `build`, so it catches whatever `build` would reject, such as `Debug` calls.
 */
export async function build(
  siteRoot: string,
  options: BuildOptions,
): Promise<Result<BuildSuccess, Diagnostic[]>> {
  const timings = options.timings;
  const config = await readConfig(siteRoot, options.siteUrl);
  if (!config.ok) return config;
  // The files sheaf.json names are part of the config, so they are read first.
  const siteHighlight = await loadSiteHighlight(
    siteRoot,
    config.value.highlight,
  );
  if (!siteHighlight.ok) return siteHighlight;

  const elmPackage = await readElmPackage(siteRoot);
  if (!elmPackage.ok) return elmPackage;

  const files = await readContentFiles(siteRoot);
  const collections = await readCollectionNames(siteRoot);
  const documents = loadContent(
    files,
    config.value,
    options.now,
    options.mode,
    collections,
  );
  if (!documents.ok) return documents;

  const names = assignValueNames(documents.value);
  if (!names.ok) return names;

  // Generated before the checks that follow, so the language server has the
  // typed references while the author fixes Markdown errors.
  await writeGenerated(
    siteRoot,
    generateElm(collections, documents.value, names.value),
  );

  timings?.step("Read content");

  // From here on every stage runs on what the one before made of the content
  // in spite of its problems, so one build reports them all.
  const diagnostics: Diagnostic[] = [];

  const parsed = await parseDocuments(
    documents.value,
    await listContentFiles(siteRoot),
    options.parsePool,
  );
  diagnostics.push(...parsed.problems);
  timings?.step("Parse Markdown");

  const highlighted = await highlightDocuments(
    siteRoot,
    config.value,
    siteHighlight.value,
    parsed.value,
  );
  diagnostics.push(...highlighted.problems);
  timings?.step("Highlight code");

  const imaged = await resolveDocumentImages(
    siteRoot,
    config.value,
    highlighted.value,
  );
  diagnostics.push(...imaged.problems);

  const staticFiles = await listStaticFiles(siteRoot);
  diagnostics.push(...staticFiles.problems);
  const { leftOut } = staticFiles.value;
  const images = imageOutputs(imaged.value.published);
  const { copies, referenced, problems, ...fingerprints } =
    await fingerprintedCopies(staticFiles.value.files, {
      basePath: config.value.basePath,
      leftOut,
      // Pages are rendered later, so a stylesheet can only be checked
      // against the other files the build writes.
      generated: [...images, robotsFile(config.value)].map(({ path }) => path),
    });
  diagnostics.push(...problems);
  const staticOutputs = [...staticFiles.value.files, ...copies];
  const leftOutFingerprints = standIns(leftOut);
  timings?.step("Images and static files");

  // Rendering runs the compiled Elm, so a missing compiler or a failed
  // compile ends the build here, reported with the problems found so far.
  const elm = await findElm(siteRoot);
  if (!elm.ok) return err([...diagnostics, ...elm.error]);
  const compiled = await compileElm(siteRoot, {
    elm: elm.value,
    optimize: options.optimize,
  });
  if (!compiled.ok) return err([...diagnostics, ...compiled.error]);
  timings?.step(compiled.value.cached ? "Compile Elm (cached)" : "Compile Elm");

  const request = encodeRequest(
    {
      origin: config.value.siteUrl.origin,
      basePath: config.value.basePath,
    },
    collections,
    imaged.value.documents,
    slugTable(documents.value),
    // A static entry left out for a bad symlink counts as written, and
    // nothing under it is checked, since its problem is already reported.
    {
      stylesheets: [
        ...fingerprints.stylesheets,
        ...leftOutFingerprints.stylesheets,
      ],
      scripts: [...fingerprints.scripts, ...leftOutFingerprints.scripts],
    },
    {
      // robots.txt is always written: the site's own, a route's or the default.
      files: [
        ...[...staticOutputs, ...images, robotsFile(config.value)].map(
          ({ path }) => path,
        ),
        ...leftOut,
      ],
      uncheckedPaths: [
        ...config.value.uncheckedPaths,
        ...leftOut.map((path) => `/${path}/`),
      ],
    },
  );
  const ran = await runElm(
    compiled.value.code,
    request,
    options.log,
    elmPackage.value,
  );
  if (!ran.ok) return err([...diagnostics, ...ran.error]);

  const response = ran.value;
  const { pages } = response;
  diagnostics.push(...response.diagnostics);
  if (diagnostics.some(({ severity }) => severity === "error")) {
    return err(diagnostics);
  }
  const outputs = [...outputFiles(response, config.value), ...images];
  // A default: the site's own file, or a route's, takes its place unreported.
  const writtenPaths = [...outputs, ...staticOutputs].map(({ path }) => path);
  if (!providesRobots(writtenPaths)) {
    outputs.push(robotsFile(config.value));
  }
  const clashes = staticClashes(outputs, staticFiles.value.files, [
    ...fingerprints.stylesheets,
    ...fingerprints.scripts,
    ...referenced,
  ]);
  if (clashes.length > 0) return err(clashes);
  timings?.step("Render");
  if (options.output !== undefined) {
    await writeSite(options.output, outputs, staticOutputs);
    timings?.step("Write dist/");
  }
  const redirects = pages.filter(({ aliasOf }) => aliasOf !== undefined);
  return ok({
    pages: pages.length - redirects.length,
    redirects: redirects.length,
    warnings: diagnostics,
  });
}

/** The origin plus base path; `siteUrl.href` may lack the trailing slash that relative paths need. */
function siteBase(config: Config): string {
  return config.siteUrl.origin + config.basePath;
}

function robotsFile(config: Config): OutputFile {
  return {
    kind: "text",
    path: "robots.txt",
    content: robotsTxt(new URL("sitemap.xml", siteBase(config)).href),
  };
}

function outputFiles(response: Response, config: Config): OutputFile[] {
  const site = siteBase(config);
  const files: OutputFile[] = response.pages.map(({ path, html, aliasOf }) => ({
    kind: "text",
    path,
    content: html,
    ...(aliasOf !== undefined && { aliasOf }),
  }));
  for (const feed of response.feeds) {
    files.push(
      {
        kind: "text",
        path: feed.rss,
        content: rssFeed(feed, feedUrls(feed, site, feed.rss), response.site),
      },
      {
        kind: "text",
        path: feed.atom,
        content: atomFeed(feed, feedUrls(feed, site, feed.atom), response.site),
      },
    );
  }
  files.push({
    kind: "text",
    path: "sitemap.xml",
    content: sitemapXml(response.sitemap),
  });
  return files;
}

async function readConfig(
  siteRoot: string,
  siteUrl: string | undefined,
): Promise<Result<Config, Diagnostic[]>> {
  let text: string;
  try {
    text = await readFile(join(siteRoot, "sheaf.json"), "utf8");
  } catch (error) {
    if (!isErrno(error) || error.code !== "ENOENT") throw error;
    return err([
      {
        severity: "error",
        title: "NO SHEAF.JSON",
        message: `There is no sheaf.json in ${siteRoot}, so this does not look like a Sheaf site.`,
        hint: 'Run this command in your site\'s folder, or create sheaf.json with { "siteUrl": "https://example.com/" }.',
      },
    ]);
  }
  return parseConfig(text, "sheaf.json", {
    ...(siteUrl === undefined ? {} : { siteUrl }),
  });
}

async function readElmPackage(
  siteRoot: string,
): Promise<Result<ElmPackage, Diagnostic[]>> {
  let text: string;
  try {
    text = await readFile(join(siteRoot, "elm.json"), "utf8");
  } catch (error) {
    if (!isErrno(error)) throw error;
    return err([
      {
        severity: "error",
        title: "BAD ELM JSON",
        message: `elm.json in ${siteRoot} could not be read: ${error.code}.`,
      },
    ]);
  }
  // `resolve` keeps the absolute directories that `init --local` writes.
  return checkElmPackage(text, (directory) =>
    existsSync(resolve(siteRoot, directory, "Sheaf.elm")),
  );
}

async function parseDocuments(
  documents: SourceDocument[],
  files: ContentFiles,
  pool: ParsePool | undefined,
): Promise<Recovered<ParsedDocument[], Diagnostic>> {
  const targets = new LinkTargets(documents, files);
  const trees = await parseAll(documents, pool);
  const problems: Diagnostic[] = [];
  const parsed = documents.map((source, n) => {
    const tree = trees[n];
    if (tree === undefined)
      throw new Error(`${source.sourcePath} was not parsed`);
    const checked = checkLinks(tree.value, source, targets);
    const found = [...tree.problems, ...checked.problems];
    problems.push(...found);
    return { source, tree: checked.value, recovered: found.length > 0 };
  });
  return { value: parsed, problems };
}

/**
 * Highlights the code of every document, drafts included, so their errors are
 * reported in every mode. Only a build with no unknown language saves the
 * cache, because a failed one has not asked for every entry the site uses.
 */
async function highlightDocuments(
  siteRoot: string,
  config: Config,
  site: SiteHighlight,
  documents: ParsedDocument[],
): Promise<Recovered<ParsedDocument[], Diagnostic>> {
  const cache = await loadHighlightCache(siteRoot);
  using highlighter = await createCodeHighlighter(
    config.highlight.theme,
    languagesIn(documents.map(({ tree }) => tree)),
    cache,
    site,
  );
  const problems: Diagnostic[] = [];
  const highlighted = documents.map((document) => {
    const result = highlightCode(document.tree, document.source, highlighter);
    problems.push(...result.problems);
    return { ...document, tree: result.value };
  });
  if (problems.length === 0) {
    const saved = await saveHighlightCache(siteRoot, cache);
    if (!saved.ok) problems.push(saved.error);
  }
  return { value: highlighted, problems };
}

/**
 * Resolves the images of every document, drafts included, so their errors are
 * reported in every mode. Only the files of documents in this build's output
 * are published, so a draft's images never reach a production `dist/`. The
 * cache keeps the files of all of them and drops the rest, but only when every
 * image was found, since a missing one may only be misspelled.
 */
async function resolveDocumentImages(
  siteRoot: string,
  config: Config,
  documents: ParsedDocument[],
): Promise<
  Recovered<{ documents: ParsedDocument[]; published: ImageFile[] }, Diagnostic>
> {
  const files = await listFiles(siteRoot, "content", "static");
  const resolved = await Promise.all(
    documents.map(async (document) => {
      const { value, problems } = await resolveImages(
        document.tree,
        document.source,
        siteRoot,
        config,
        files,
      );
      return {
        document: {
          source: document.source,
          tree: value.tree,
          recovered: document.recovered,
          ...(value.image && { image: value.image }),
        },
        imageFiles: value.files,
        published: document.source.excluded ? [] : value.files,
        problems,
      };
    }),
  );
  const problems = resolved.flatMap(({ problems }) => problems);
  if (problems.length === 0) {
    await pruneImageCache(
      siteRoot,
      resolved.flatMap(({ imageFiles }) => imageFiles),
    );
  }
  return {
    value: {
      documents: resolved.map(({ document }) => document),
      published: resolved.flatMap(({ published }) => published),
    },
    problems,
  };
}
