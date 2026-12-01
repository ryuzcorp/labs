#!/usr/bin/env node
import stylex from "@stylexjs/unplugin";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { createHash } from "node:crypto";
import { existsSync, realpathSync, watch } from "node:fs";
import type { Server } from "node:http";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { InMemory, RenderJobs } from "./alchemy/index.ts";
import { Composition } from "./index.ts";
import type { Composition as CompositionShape, Prepared } from "./composition.ts";
import type { Track } from "./track.ts";
import {
  EncoderLive,
  FrameCaptureLive,
  ManifestStore,
  ManifestStoreLive,
  RenderContext,
  RenderExecutorLive,
} from "./render/index.ts";

export type ParsedArgs =
  | { readonly _tag: "Help" }
  | { readonly _tag: "ArgsError"; readonly stage: "args"; readonly message: string }
  | { readonly _tag: "Dev"; readonly entry: string; readonly props: string; readonly port: number }
  | {
      readonly _tag: "Render";
      readonly entry: string;
      readonly props: string;
      readonly out: string;
      readonly replayDir: string;
    }
  | { readonly _tag: "Inspect"; readonly manifest: string; readonly frame: number }
  | { readonly _tag: "ReplayPng"; readonly manifest: string; readonly frame: number; readonly out: string }
  | { readonly _tag: "ReplayMp4"; readonly manifest: string; readonly out: string };

type LoadedComposition = CompositionShape<unknown, unknown, Record<string, Track>, unknown, never, never>;
type LoadedPrepared = Prepared<unknown, unknown, Record<string, Track>, unknown, unknown, unknown>;

function takeFlag(argv: readonly string[], names: readonly string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    if (names.includes(argv[i] as string)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) return null;
      return next;
    }
  }
  return null;
}

function firstPositional(argv: readonly string[]): string | undefined {
  const first = argv[0];
  return first !== undefined && !first.startsWith("--") ? first : undefined;
}

function parsePort(raw: string | null): number | null {
  if (raw === null) return 4173;
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

function parseFrame(raw: string | null): number | null {
  if (raw === null) return null;
  const frame = Number(raw);
  if (!Number.isSafeInteger(frame) || frame < 0) return null;
  return frame;
}

export function replayDirForOut(out: string): string {
  const ext = extname(out);
  const base = ext.length > 0 ? out.slice(0, -ext.length) : out;
  return `${base}.areia`;
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    return { _tag: "Help" };
  }
  if (command === "dev") {
    const entry = firstPositional(rest);
    if (entry === undefined) return { _tag: "ArgsError", stage: "args", message: "dev requires <view.tsx>" };
    const props = takeFlag(rest, ["--props"]);
    if (props === null) return { _tag: "ArgsError", stage: "args", message: "dev requires --props <file>" };
    const port = parsePort(takeFlag(rest, ["--port"]));
    if (port === null) return { _tag: "ArgsError", stage: "args", message: "dev requires a valid --port <n>" };
    return { _tag: "Dev", entry, props, port };
  }
  if (command === "render") {
    const entry = firstPositional(rest);
    if (entry === undefined) return { _tag: "ArgsError", stage: "args", message: "render requires <view.tsx>" };
    const props = takeFlag(rest, ["--props"]);
    if (props === null) return { _tag: "ArgsError", stage: "args", message: "render requires --props <file>" };
    const out = takeFlag(rest, ["--out"]);
    if (out === null) return { _tag: "ArgsError", stage: "args", message: "render requires --out <file>" };
    return { _tag: "Render", entry, props, out, replayDir: replayDirForOut(out) };
  }
  if (command === "inspect") {
    const manifest = firstPositional(rest);
    if (manifest === undefined) {
      return { _tag: "ArgsError", stage: "args", message: "inspect requires <render.json>" };
    }
    const frame = parseFrame(takeFlag(rest, ["--frame"]));
    if (frame === null) return { _tag: "ArgsError", stage: "args", message: "inspect requires --frame <n>" };
    return { _tag: "Inspect", manifest, frame };
  }
  if (command === "replay") {
    const manifest = firstPositional(rest);
    if (manifest === undefined) {
      return { _tag: "ArgsError", stage: "args", message: "replay requires <render.json>" };
    }
    const frameRaw = takeFlag(rest, ["--frame"]);
    const out = takeFlag(rest, ["--out"]);
    if (frameRaw === null && out === null) {
      return {
        _tag: "ArgsError",
        stage: "args",
        message: "replay requires --frame <n> and --out <file>, or --out <file.mp4>",
      };
    }
    if (out === null) return { _tag: "ArgsError", stage: "args", message: "replay requires --out <file>" };
    if (frameRaw !== null) {
      const frame = parseFrame(frameRaw);
      if (frame === null) return { _tag: "ArgsError", stage: "args", message: "replay requires a valid --frame <n>" };
      return { _tag: "ReplayPng", manifest, frame, out };
    }
    return { _tag: "ReplayMp4", manifest, out };
  }
  return { _tag: "ArgsError", stage: "args", message: `unknown command ${command}` };
}

const STAGE_BY_TAG: Record<string, string> = {
  PropsInvalid: "props",
  PreparationFailed: "preparation",
  BuildFailed: "build",
  ManifestInvalid: "manifest",
  CaptureFailed: "capture",
  EncodingFailed: "encoding",
  FrameOutOfRange: "frame",
};

const KNOWN_STAGES: Record<string, true> = {
  args: true,
  props: true,
  preparation: true,
  build: true,
  manifest: true,
  capture: true,
  encoding: true,
  frame: true,
  job: true,
};

export function formatFailure(error: unknown): { stage: string; message: string } {
  if (typeof error !== "object" || error === null) {
    return { stage: "job", message: String(error) };
  }
  const failure = error as {
    readonly _tag?: unknown;
    readonly message?: unknown;
    readonly stage?: unknown;
    readonly summary?: unknown;
  };
  const rawMessage = typeof failure.message === "string" ? failure.message : "";
  const summary = typeof failure.summary === "string" ? failure.summary : "";
  const message = rawMessage.length > 0 ? rawMessage : summary.length > 0 ? summary : String(error);
  const tag = typeof failure._tag === "string" ? failure._tag : "";
  if (tag === "RenderJobFailed") {
    const inner = typeof failure.stage === "string" ? failure.stage : null;
    return { stage: inner !== null && KNOWN_STAGES[inner] === true ? inner : "job", message };
  }
  return { stage: STAGE_BY_TAG[tag] ?? "job", message };
}

function fail(stage: string, message: string): never {
  process.stderr.write(`areia: ${stage}: ${message}\n`);
  process.exit(1);
}

function failTagged(error: unknown): never {
  const formatted = formatFailure(error);
  fail(formatted.stage, formatted.message);
}

export function printHelp(): void {
  process.stdout.write(
    [
      "areia dev <view.tsx> --props <file> [--port N]",
      "areia render <view.tsx> --props <file> --out <file.mp4>",
      "areia inspect <render.json> --frame N",
      "areia replay <render.json> --frame N --out <file.png>",
      "areia replay <render.json> --out <file.mp4>",
      "areia --help",
      "",
    ].join("\n"),
  );
}

function packageDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "..");
}

function inSourceTree(): boolean {
  return import.meta.url.includes("/src/");
}

export function sourceAliases(): readonly { readonly find: string; readonly replacement: string }[] {
  if (!inSourceTree()) return [];
  const pkg = packageDir();
  return [
    { find: "areia/dom/jsx-dev-runtime", replacement: resolve(pkg, "src/dom/jsx-dev-runtime.ts") },
    { find: "areia/dom/jsx-runtime", replacement: resolve(pkg, "src/dom/jsx-runtime.ts") },
    { find: "areia/dom", replacement: resolve(pkg, "src/dom/index.ts") },
    { find: "areia", replacement: resolve(pkg, "src/index.ts") },
  ];
}

function isComposition(value: unknown): value is LoadedComposition {
  return typeof value === "object" && value !== null && "sampleFrame" in value && "prepareProps" in value && "id" in value;
}

function siblingVideoPath(viewPath: string): string | null {
  const match = /^(.*)\.view\.(tsx|ts)$/.exec(basename(viewPath));
  if (match === null) return null;
  const stem = match[1];
  if (stem === undefined) return null;
  const dir = dirname(viewPath);
  const ts = resolve(dir, `${stem}.video.ts`);
  const tsx = resolve(dir, `${stem}.video.tsx`);
  if (existsSync(ts)) return ts;
  if (existsSync(tsx)) return tsx;
  return ts;
}

async function readPropsFile(propsPath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(propsPath, "utf8");
  } catch (error) {
    fail("props", error instanceof Error ? error.message : String(error));
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    fail("props", error instanceof Error ? error.message : String(error));
  }
}

function interruptOnSigint<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  return Effect.raceFirst(
    self,
    Effect.callback<never>((resume, signal) => {
      const onSignal = (): void => {
        resume(Effect.interrupt);
      };
      process.once("SIGINT", onSignal);
      signal.addEventListener("abort", () => {
        process.off("SIGINT", onSignal);
      });
    }),
  );
}

async function loadComposition(videoPath: string): Promise<LoadedComposition> {
  const server = await createViteServer({
    root: packageDir(),
    server: { middlewareMode: true, fs: { allow: [packageDir(), process.cwd()] } },
    appType: "custom",
    resolve: { alias: [...sourceAliases()] },
  });
  try {
    const loaded: unknown = await server.ssrLoadModule(videoPath);
    const mod = loaded as { readonly default?: unknown };
    if (!isComposition(mod.default)) fail("build", `default export missing in ${videoPath}`);
    return mod.default;
  } finally {
    await server.close();
  }
}

async function prepareComposition(viewPath: string, rawProps: unknown): Promise<LoadedPrepared> {
  const entry = resolve(viewPath);
  const videoPath = siblingVideoPath(entry);
  if (videoPath === null || !existsSync(videoPath)) {
    fail("build", `missing sibling video module for ${entry}`);
  }
  const composition = await loadComposition(videoPath);
  return Effect.runPromise(Composition.prepare(composition, rawProps));
}

function renderLayer(manifestPath: string, outPath: string): Layer.Layer<RenderJobs> {
  return InMemory.pipe(
    Layer.provide(RenderExecutorLive),
    Layer.provide(
      Layer.mergeAll(FrameCaptureLive, EncoderLive, Layer.succeed(RenderContext, { manifestPath, outPath })),
    ),
  );
}

async function freezeManifest(entry: string, prepared: LoadedPrepared, destination: string): Promise<string> {
  await mkdir(dirname(destination), { recursive: true });
  const program = Effect.gen(function* () {
    const store = yield* ManifestStore;
    return yield* store.freeze({ entry: resolve(entry), prepared, destination: resolve(destination) });
  });
  const frozen = await Effect.runPromise(program.pipe(Effect.provide(ManifestStoreLive)));
  return frozen.id;
}

async function runJob(
  manifestId: string,
  manifestPath: string,
  outPath: string,
  target: { readonly _tag: "Mp4" } | { readonly _tag: "Png"; readonly frame: number },
): Promise<string> {
  const program = Effect.gen(function* () {
    const jobs = yield* RenderJobs;
    const submitted = yield* jobs.submit({ manifestId, target });
    const artifact = yield* jobs.awaitResult(submitted.id);
    return artifact.path;
  });
  return Effect.runPromise(
    interruptOnSigint(program).pipe(Effect.provide(renderLayer(resolve(manifestPath), resolve(outPath)))),
  );
}

async function verifyManifest(manifestPath: string): Promise<{
  readonly entries: { readonly html: string; readonly js: string };
  readonly input: unknown;
  readonly composition: { readonly durationInFrames: number };
}> {
  const program = Effect.gen(function* () {
    const store = yield* ManifestStore;
    return yield* store.verify(resolve(manifestPath));
  });
  return Effect.runPromise(program.pipe(Effect.provide(ManifestStoreLive)));
}

async function manifestDigest(manifestPath: string): Promise<string> {
  const bytes = await readFile(resolve(manifestPath));
  return createHash("sha256").update(bytes).digest("hex");
}

async function runRender(entry: string, propsPath: string, out: string, replayDir: string): Promise<void> {
  const outAbs = resolve(out);
  const replayAbs = resolve(replayDir);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  if (existsSync(replayAbs)) fail("args", `replay directory exists: ${replayDir}`);
  const rawProps = await readPropsFile(propsPath);
  const prepared = await prepareComposition(entry, rawProps);
  const manifestId = await freezeManifest(entry, prepared, replayAbs);
  await mkdir(dirname(outAbs), { recursive: true });
  const finalPath = await runJob(manifestId, join(replayAbs, "render.json"), outAbs, { _tag: "Mp4" });
  process.stdout.write(`${finalPath}\n`);
}

async function runInspect(manifestPath: string, frame: number): Promise<void> {
  const manifest = await verifyManifest(manifestPath);
  const jsPath = resolve(dirname(resolve(manifestPath)), manifest.entries.js);
  let loaded: unknown;
  try {
    // Path comes from the frozen manifest, so it cannot be a static import.
    loaded = await import(pathToFileURL(jsPath).href);
  } catch (error) {
    fail("manifest", error instanceof Error ? error.message : String(error));
  }
  const mod = loaded as { readonly default?: unknown };
  if (!isComposition(mod.default)) fail("manifest", `headless entry did not export a composition: ${jsPath}`);
  const prepared = await Effect.runPromise(Composition.restore(mod.default, manifest.input));
  const result = Composition.inspectAt(prepared, frame);
  if (result._tag === "FrameOutOfRange") failTagged(result);
  process.stdout.write(
    `${JSON.stringify({ frame: result.frame, time: result.time, output: result.output, tracks: result.tracks })}\n`,
  );
}

async function runReplayPng(manifestPath: string, frame: number, out: string): Promise<void> {
  const outAbs = resolve(out);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  const manifest = await verifyManifest(manifestPath);
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= manifest.composition.durationInFrames) {
    fail("frame", `frame ${frame} out of range for ${manifest.composition.durationInFrames} frames`);
  }
  await mkdir(dirname(outAbs), { recursive: true });
  const manifestId = await manifestDigest(manifestPath);
  const finalPath = await runJob(manifestId, resolve(manifestPath), outAbs, { _tag: "Png", frame });
  process.stdout.write(`${finalPath}\n`);
}

async function runReplayMp4(manifestPath: string, out: string): Promise<void> {
  const outAbs = resolve(out);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  await verifyManifest(manifestPath);
  await mkdir(dirname(outAbs), { recursive: true });
  const manifestId = await manifestDigest(manifestPath);
  const finalPath = await runJob(manifestId, resolve(manifestPath), outAbs, { _tag: "Mp4" });
  process.stdout.write(`${finalPath}\n`);
}

async function runDev(entry: string, propsPath: string, port: number): Promise<void> {
  const entryAbs = resolve(entry);
  const clientPath = resolve(packageDir(), "src/preview/client.ts");
  const shellPath = resolve(packageDir(), "src/preview/shell.html");
  const previewPlugin = {
    name: "areia-preview",
    resolveId(id: string): string | undefined {
      if (id === "/areia-preview-client.ts" || id === "areia-preview-client.ts") return clientPath;
      if (id === "__areia_view" || id === "\0__areia_view") return "\0__areia_view";
      return undefined;
    },
    load(id: string): string | undefined {
      if (id === "\0__areia_view") return `export { default } from ${JSON.stringify(entryAbs)};\n`;
      return undefined;
    },
  };
  const program = Effect.gen(function* () {
    const viteServer: ViteDevServer = yield* Effect.acquireRelease(
      Effect.promise(() =>
        createViteServer({
          root: process.cwd(),
          server: {
            middlewareMode: true,
            fs: { allow: [packageDir(), process.cwd(), dirname(entryAbs)] },
          },
          appType: "custom",
          resolve: { alias: [...sourceAliases()] },
          oxc: { jsx: { runtime: "automatic", importSource: "areia/dom" } },
          plugins: [stylex.vite({ useCSSLayers: true, dev: true, runtimeInjection: true }), previewPlugin],
        }),
      ),
      (server) => Effect.promise(() => server.close()),
    );
    yield* Effect.acquireRelease(
      Effect.callback<Server, Error>((resume) => {
        const server = createServer((req, res) => {
          void (async (): Promise<void> => {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
              const html = await readFile(shellPath, "utf8");
              res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
              res.end(html);
              return;
            }
            if (req.method === "GET" && url.pathname === "/__areia/props") {
              const text = await readFile(resolve(propsPath), "utf8");
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(text);
              return;
            }
            viteServer.middlewares(req, res, () => {
              res.writeHead(404);
              res.end("not found");
            });
          })().catch((error: unknown) => {
            res.writeHead(500);
            res.end(error instanceof Error ? error.message : String(error));
          });
        });
        server.once("error", (error: Error) => {
          resume(Effect.fail(error));
        });
        server.listen(port, "127.0.0.1", () => {
          resume(Effect.succeed(server));
        });
      }),
      (server) => Effect.sync(() => server.close()),
    );
    const watcher = watch(resolve(propsPath), () => {
      viteServer.ws.send({ type: "custom", event: "areia:props" });
    });
    yield* Effect.addFinalizer(() => Effect.sync(() => watcher.close()));
    yield* Effect.sync(() => process.stdout.write(`http://127.0.0.1:${port}\n`));
    yield* Effect.never;
  });
  await Effect.runPromise(Effect.scoped(interruptOnSigint(program))).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("EADDRINUSE")) fail("args", `port ${port} is busy`);
    failTagged(error);
  });
}

async function main(argv: readonly string[]): Promise<void> {
  const parsed = parseArgs(argv);
  switch (parsed._tag) {
    case "Help":
      printHelp();
      return;
    case "ArgsError":
      fail(parsed.stage, parsed.message);
    case "Dev":
      await runDev(parsed.entry, parsed.props, parsed.port);
      break;
    case "Render":
      await runRender(parsed.entry, parsed.props, parsed.out, parsed.replayDir);
      break;
    case "Inspect":
      await runInspect(parsed.manifest, parsed.frame);
      break;
    case "ReplayPng":
      await runReplayPng(parsed.manifest, parsed.frame, parsed.out);
      break;
    case "ReplayMp4":
      await runReplayMp4(parsed.manifest, parsed.out);
      break;
  }
}

const entryArg = process.argv[1];
const invokedAsScript =
  typeof entryArg === "string" && realpathSync(entryArg) === fileURLToPath(import.meta.url);

if (invokedAsScript) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (/interrupt/i.test(message)) fail("job", "interrupted");
    failTagged(error);
  });
}
