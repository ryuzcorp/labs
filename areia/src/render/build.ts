import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import stylex from "@stylexjs/unplugin";
import { Effect, Layer } from "effect";
import type { Plugin } from "vite";
import { build } from "vite";
import { BuildFailed } from "./errors.ts";
import { ManifestInvalid } from "./errors.ts";
import type { AnyTimeline, Snapshot } from "../index.ts";
import type { FrozenModule, RenderManifestV4 } from "./manifest.ts";
import { defaultEncodeSettings } from "../export/index.ts";
import type { VideoCodec } from "../export/index.ts";
import {
  buildManifestObject,
  coerceFrozenModule,
  collectBundleFiles,
  hashBundleFile,
  ManifestStore,
  verifyDirectory,
  verifyManifest,
  writeManifestFile,
} from "./manifest.ts";

const CHROMIUM_VERSION = "159.0.8154.6";

export interface FreezeInput {
  readonly entry: string;
  readonly timeline: {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly frameRate: number;
    readonly duration: number;
  };
  readonly encoded: {
    readonly params: unknown;
    readonly prepared: Readonly<Record<string, unknown>>;
  };
  readonly destination: string;
  readonly codec: VideoCodec;
}

export interface FreezeResult {
  readonly id: string;
  readonly directory: string;
  readonly manifest: RenderManifestV4;
  readonly htmlPath: string;
  readonly jsPath: string;
}

// `src/render/build.ts` -> `<pkg>`, and `dist/render/build.js` -> `<pkg>`.
const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
function sourceAliases(pkgRoot: string): readonly { readonly find: string | RegExp; readonly replacement: string }[] {
  return [
    { find: "areia/dom/jsx-dev-runtime", replacement: join(pkgRoot, "src/dom/jsx-dev-runtime.ts") },
    { find: "areia/dom/jsx-runtime", replacement: join(pkgRoot, "src/dom/jsx-runtime.ts") },
    { find: "areia/dom", replacement: join(pkgRoot, "src/dom/index.ts") },
    { find: "areia/export", replacement: join(pkgRoot, "src/export/index.ts") },
    { find: "areia/renderer/html-canvas", replacement: join(pkgRoot, "src/renderer/html-canvas.ts") },
    { find: /^areia$/, replacement: join(pkgRoot, "src/index.ts") },
  ];
}

/** Resolve bare `areia*`/`effect*` imports against the package under test. */
function areiaResolvePackage(pkgRoot: string): Plugin {
  return {
    name: "areia-resolve-package",
    async resolveId(id, _importer, options) {
      if (id !== "effect" && !id.startsWith("effect/") && id !== "areia" && !id.startsWith("areia/")) {
        return undefined;
      }
      return this.resolve(id, join(pkgRoot, "package.json"), { ...options, skipSelf: true });
    },
  };
}

function stylexPlugin(): Plugin {
  return stylex.vite({ useCSSLayers: true, dev: false, runtimeInjection: false });
}

function readPackageVersion(pkgRoot: string): string {
  try {
    const parsed = JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")) as { readonly version?: unknown };
    if (typeof parsed.version === "string") return parsed.version;
  } catch {
    // fall through to BuildFailed
  }
  throw new BuildFailed({ message: `cannot read areia version from ${join(pkgRoot, "package.json")}` });
}

function readPlaywrightVersion(_pkgRoot: string): string {
  try {
    const require = createRequire(import.meta.url);
    const parsed = JSON.parse(readFileSync(require.resolve("playwright/package.json"), "utf8")) as {
      readonly version?: unknown;
    };
    if (typeof parsed.version === "string") return parsed.version;
  } catch {
    // fall through to BuildFailed
  }
  throw new BuildFailed({ message: "cannot read playwright version" });
}

/** Playwright version for the manifest renderer block. */

async function buildHeadlessBundle(
  timelineAbs: string,
  bundleDir: string,
  pkgRoot: string,
  inRepoSource: boolean,
): Promise<void> {
  const tmp = await mkdtemp(join(tmpdir(), "areia-headless-"));
  try {
    const entry = join(tmp, "entry.ts");
    await writeFile(entry, `export { default } from ${JSON.stringify(timelineAbs)};\nexport { Video } from "areia";\n`);
    await build({
      configFile: false,
      logLevel: "warn",
      root: tmp,
      publicDir: false,
      resolve: { alias: inRepoSource ? sourceAliases(pkgRoot) : [] },
      oxc: { jsx: { runtime: "automatic", importSource: "areia/dom" } },
      plugins: [areiaResolvePackage(pkgRoot), stylexPlugin()],
      build: {
        outDir: bundleDir,
        emptyOutDir: false,
        minify: false,
        assetsInlineLimit: 100 * 1024 * 1024,
        lib: {
          entry,
          formats: ["es"],
          fileName: () => "headless.mjs",
          // Timelines import CSS; headless evaluation never applies it, but lib mode must name the file.
          cssFileName: "headless",
        },
        rollupOptions: {
          external: [],
          output: { codeSplitting: false },
        },
      },
    });
    if (!existsSync(join(bundleDir, "headless.mjs"))) {
      throw new BuildFailed({ message: "headless build did not emit bundle/headless.mjs" });
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

function browserEntrySource(timelineAbs: string, stylexCssAbs: string): string {
  return `/** @jsxImportSource areia/dom */
import * as Effect from "effect/Effect";
import timeline from ${JSON.stringify(timelineAbs)};
import { Video } from "areia";
import { defaultEncodeSettings, exportVideo, mediabunnySink, renderStill } from "areia/export";
import type { ExportReport, VideoCodec } from "areia/export";
import { htmlCanvas } from "areia/renderer/html-canvas";
import ${JSON.stringify(stylexCssAbs)};

declare global {
  interface Window {
    __areiaInput: unknown;
    __areiaWrite: (base64: string, position: number) => Promise<void>;
    __areiaProgress: (index: number, total: number) => void;
    __areia: {
      readonly ready: Promise<void>;
      readonly exportVideo: (args: {
        readonly checksums: readonly string[];
        readonly settings: { readonly codec: VideoCodec; readonly bitrate: number; readonly container: "mp4" | "webm" };
      }) => Promise<ExportReport>;
      readonly renderStill: (frame: number) => Promise<string>;
    };
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

const snapshot = Effect.runSync(Video.restore(timeline, window.__areiaInput));

window.__areia = {
  ready: document.fonts.ready.then(() => undefined),
  exportVideo: async (args) => {
    const renderer = htmlCanvas();
    const sink = await mediabunnySink({
      size: { width: timeline.resolution.width, height: timeline.resolution.height },
      frameRate: timeline.frameRate,
      settings: { ...defaultEncodeSettings, ...args.settings },
      write: (chunk, position) => window.__areiaWrite(toBase64(chunk), position),
    });
    try {
      return await exportVideo({
        snapshot,
        renderer,
        sink,
        onFrame: (sample, index, total) => {
          const expected = args.checksums[index];
          if (expected !== undefined && sample.hash !== expected) {
            throw new Error(\`sample hash mismatch at frame \${String(index)}: expected \${expected}, got \${sample.hash}\`);
          }
          window.__areiaProgress(index, total);
        },
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "_tag" in error && error._tag === "ExportUnsupported") {
        throw new Error(\`ExportUnsupported: \${error instanceof Error ? error.message : String(error)}\`);
      }
      throw error;
    }
  },
  renderStill: async (frame) => toBase64(await renderStill({ snapshot, renderer: htmlCanvas(), frame })),
};
`;
}

function browserIndexHtml(width: number, height: number): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>html,body{margin:0;overflow:hidden;width:${width}px;height:${height}px}#stage{width:${width}px;height:${height}px}</style>
</head>
<body>
<div id="stage"></div>
<script type="module" src="./entry.tsx"></script>
</body>
</html>
`;
}

async function buildBrowserBundle(
  timelineAbs: string,
  bundleDir: string,
  pkgRoot: string,
  inRepoSource: boolean,
  width: number,
  height: number,
): Promise<void> {
  const tmp = await mkdtemp(join(tmpdir(), "areia-browser-"));
  try {
    await writeFile(join(tmp, "entry.tsx"), browserEntrySource(timelineAbs, join(pkgRoot, "src/stylex.css")));
    await writeFile(join(tmp, "index.html"), browserIndexHtml(width, height));
    await build({
      configFile: false,
      logLevel: "warn",
      root: tmp,
      base: "./",
      publicDir: false,
      resolve: { alias: inRepoSource ? sourceAliases(pkgRoot) : [] },
      oxc: { jsx: { runtime: "automatic", importSource: "areia/dom" } },
      plugins: [areiaResolvePackage(pkgRoot), stylexPlugin()],
      build: {
        outDir: bundleDir,
        emptyOutDir: false,
      },
    });
    if (!existsSync(join(bundleDir, "index.html"))) {
      throw new BuildFailed({ message: "browser build did not emit bundle/index.html" });
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

async function doFreeze(input: FreezeInput): Promise<FreezeResult> {
  const destination = resolve(input.destination);
  try {
    await stat(destination);
    throw new ManifestInvalid({ message: `replay directory exists: ${destination}` });
  } catch (error) {
    if (error instanceof ManifestInvalid) throw error;
    // missing: proceed
  }
  const entryAbs = resolve(input.entry);
  try {
    await stat(entryAbs);
  } catch {
    throw new BuildFailed({ message: `timeline entry not found: ${input.entry}` });
  }
  if (!/\.timeline\.(tsx|ts)$/.test(entryAbs)) {
    throw new BuildFailed({
      message: `entry must be a *.timeline.tsx or *.timeline.ts module default-exporting a timeline: ${input.entry}`,
    });
  }
  // True when running from source (`src/render/`), so `areia/*` aliases resolve to `src/`.
  const inRepoSource = import.meta.url.includes("/src/render/");
  const areiaVersion = readPackageVersion(packageRoot);
  const playwrightVersion = readPlaywrightVersion(packageRoot);
  const { timeline, encoded, codec } = input;

  const bundleDir = join(destination, "bundle");
  await mkdir(bundleDir, { recursive: true });
  await buildHeadlessBundle(entryAbs, bundleDir, packageRoot, inRepoSource);
  await buildBrowserBundle(entryAbs, bundleDir, packageRoot, inRepoSource, timeline.width, timeline.height);

  const headlessPath = join(bundleDir, "headless.mjs");
  // Dynamic import: the frozen bundle was just emitted by the headless build,
  // so its path is only known at runtime and it cannot be a static import.
  const mod: unknown = await import(pathToFileURL(headlessPath).href);
  let frozen: FrozenModule;
  try {
    frozen = coerceFrozenModule(mod, headlessPath);
  } catch (error) {
    throw new BuildFailed({
      message: error instanceof Error ? error.message : String(error),
    });
  }
  let snapshot: Snapshot<AnyTimeline>;
  try {
    snapshot = await Effect.runPromise(frozen.Video.restore(frozen.timeline, encoded));
  } catch (error) {
    throw new BuildFailed({
      message: `frozen bundle restore failed: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
  const checksums = frozen.Video.checksums(snapshot);
  if (!Array.isArray(checksums) || checksums.length !== timeline.duration || checksums.some((c) => typeof c !== "string")) {
    throw new BuildFailed({
      message: `frozen bundle must checksum every frame: expected ${timeline.duration} hashes`,
    });
  }

  const rels = await collectBundleFiles(bundleDir);
  const files = await Promise.all(
    rels.map(async (rel) => ({ path: `bundle/${rel}`, sha256: await hashBundleFile(bundleDir, rel) })),
  );
  const manifest = buildManifestObject({
    timeline: { name: timeline.name, width: timeline.width, height: timeline.height, frameRate: timeline.frameRate, duration: timeline.duration },
    input: encoded,
    checksums,
    entries: { html: "bundle/index.html", js: "bundle/headless.mjs" },
    files,
    renderer: {
      areia: areiaVersion,
      playwright: playwrightVersion,
      chromium: CHROMIUM_VERSION,
      id: "html-canvas",
      capture: {
        locale: "en-US",
        timezone: "UTC",
        deviceScaleFactor: 1,
      },
    },
    encoding: {
      encoder: "webcodecs",
      codec,
      bitrate: defaultEncodeSettings.bitrate,
      container: "mp4",
      frameRate: timeline.frameRate,
      width: timeline.width,
      height: timeline.height,
      frames: timeline.duration,
    },
  });
  const { id } = await writeManifestFile(destination, manifest);
  return {
    id,
    directory: destination,
    manifest,
    htmlPath: join(destination, "bundle/index.html"),
    jsPath: join(destination, "bundle/headless.mjs"),
  };
}

export function freezeEntry(input: FreezeInput): Effect.Effect<FreezeResult, BuildFailed | ManifestInvalid> {
  return Effect.tryPromise({
    try: () => doFreeze(input),
    catch: (error) =>
      error instanceof BuildFailed || error instanceof ManifestInvalid
        ? error
        : new BuildFailed({ message: error instanceof Error ? error.message : String(error) }),
  });
}

export const ManifestStoreLive = Layer.succeed(ManifestStore, {
  freeze: (input: FreezeInput) =>
    freezeEntry(input).pipe(
      Effect.map((result) => ({ id: result.id, manifestPath: join(result.directory, "render.json") })),
    ),
  verify: (renderJsonPath: string) =>
    verifyManifest(renderJsonPath).pipe(Effect.map((verified) => verified.manifest)),
  read: (dir: string) =>
    verifyDirectory(dir).pipe(Effect.map((verified) => verified.manifest)),
});
