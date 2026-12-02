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
import { fileURLToPath } from "node:url";
import { createServer as createViteServer, type ViteDevServer } from "vite";
import { InMemory, RenderJobs } from "./alchemy/index.ts";
import { Video } from "./index.ts";
import type { AnyTimeline, Snapshot } from "./index.ts";
import {
  freezeEntry,
  loadFrozen,
  RenderContext,
  RenderExecutorLive,
  VideoHostLive,
} from "./render/index.ts";
import type { VideoCodec } from "./export/index.ts";

export type ParsedArgs =
  | { readonly _tag: "Help" }
  | { readonly _tag: "ArgsError"; readonly stage: "args"; readonly message: string }
  | { readonly _tag: "Dev"; readonly entry: string; readonly params: string; readonly port: number }
  | {
      readonly _tag: "Render";
      readonly entry: string;
      readonly params: string;
      readonly out: string;
      readonly replayDir: string;
      readonly codec: VideoCodec;
    }
  | { readonly _tag: "Inspect"; readonly manifest: string; readonly frame: number }
  | { readonly _tag: "ReplayPng"; readonly manifest: string; readonly frame: number; readonly out: string }
  | { readonly _tag: "ReplayMp4"; readonly manifest: string; readonly out: string }
  | { readonly _tag: "Status" };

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

function parseCodec(raw: string | null): VideoCodec | null {
  if (raw === null) return "avc";
  switch (raw) {
    case "avc":
    case "vp9":
    case "av1":
      return raw;
    default:
      return null;
  }
}
export function replayDirForOut(out: string): string {
  const ext = extname(out);
  const base = ext.length > 0 ? out.slice(0, -ext.length) : out;
  return `${base}.areia`;
}

function isTimelineEntry(entry: string): boolean {
  return entry.endsWith(".timeline.tsx") || entry.endsWith(".timeline.ts");
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    return { _tag: "Help" };
  }
  if (command === "dev") {
    const entry = firstPositional(rest);
    if (entry === undefined) return { _tag: "ArgsError", stage: "args", message: "dev requires <entry.timeline.tsx>" };
    if (!isTimelineEntry(entry)) {
      return { _tag: "ArgsError", stage: "args", message: `dev entry must be a *.timeline.tsx or *.timeline.ts file: ${entry}` };
    }
    const params = takeFlag(rest, ["--params"]);
    if (params === null) return { _tag: "ArgsError", stage: "args", message: "dev requires --params <file>" };
    const port = parsePort(takeFlag(rest, ["--port"]));
    if (port === null) return { _tag: "ArgsError", stage: "args", message: "dev requires a valid --port <n>" };
    return { _tag: "Dev", entry, params, port };
  }
  if (command === "render") {
    const entry = firstPositional(rest);
    if (entry === undefined) {
      return { _tag: "ArgsError", stage: "args", message: "render requires <entry.timeline.tsx>" };
    }
    if (!isTimelineEntry(entry)) {
      return {
        _tag: "ArgsError",
        stage: "args",
        message: `render entry must be a *.timeline.tsx or *.timeline.ts file: ${entry}`,
      };
    }
    const params = takeFlag(rest, ["--params"]);
    if (params === null) return { _tag: "ArgsError", stage: "args", message: "render requires --params <file>" };
    const out = takeFlag(rest, ["--out"]);
    if (out === null) return { _tag: "ArgsError", stage: "args", message: "render requires --out <file>" };
    const codec = parseCodec(takeFlag(rest, ["--codec"]));
    if (codec === null) return { _tag: "ArgsError", stage: "args", message: "render requires --codec to be avc, vp9 or av1" };
    return { _tag: "Render", entry, params, out, replayDir: replayDirForOut(out), codec };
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
  if (command === "status") {
    return { _tag: "Status" };
  }
  return { _tag: "ArgsError", stage: "args", message: `unknown command ${command}` };
}

const STAGE_BY_TAG: Record<string, string> = {
  ParamsInvalid: "params",
  PreparationFailed: "preparation",
  MarkerOutOfRange: "preparation",
  TimelineInvalid: "preparation",
  KeyframesInvalid: "preparation",
  InputInvalid: "manifest",
  BuildFailed: "build",
  ManifestInvalid: "manifest",
  CaptureFailed: "capture",
  RenderFailed: "capture",
  EncodingFailed: "encoding",
  ExportUnsupported: "encoding",
  ExportAborted: "job",
  FrameOutOfRange: "frame",
};

const KNOWN_STAGES: Record<string, true> = {
  args: true,
  params: true,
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
  if (tag === "ArgsError") {
    const stage = typeof failure.stage === "string" && KNOWN_STAGES[failure.stage] === true ? failure.stage : "args";
    return { stage, message };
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
      "areia dev <entry.timeline.tsx> --params <file> [--port N]",
      "areia render <entry.timeline.tsx> --params <file> --out <file.mp4> [--codec avc|vp9|av1]",
      "areia inspect <render.json> --frame N",
      "areia replay <render.json> --frame N --out <file.png>",
      "areia replay <render.json> --out <file.mp4>   (re-encodes with the codec recorded in render.json)",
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
    { find: "areia/export", replacement: resolve(pkg, "src/export/index.ts") },
    { find: "areia/renderer/html-canvas", replacement: resolve(pkg, "src/renderer/html-canvas.ts") },
    { find: "areia", replacement: resolve(pkg, "src/index.ts") },
  ];
}

/** Thrown when a CLI entry does not point at a timeline module. Maps to the `args` stage. */
export class TimelineEntryError extends Error {
  readonly _tag = "ArgsError";
  readonly stage = "args" as const;
  constructor(message: string) {
    super(message);
    this.name = "TimelineEntryError";
  }
}

function isFrameOutOfRange<A>(value: A | { readonly _tag: "FrameOutOfRange" }): value is { readonly _tag: "FrameOutOfRange" } {
  return typeof value === "object" && value !== null && "_tag" in value && value._tag === "FrameOutOfRange";
}

/**
 * The Node-side timeline loader: a Vite middleware-mode server with StyleX
 * runtime injection disabled (it touches `document`, which crashes SSR), the
 * `areia/dom` JSX runtime, and the same package-resolve approach the render
 * build uses. Shared by render preparation and the dev server.
 */
async function createTimelineLoader(entryAbs: string): Promise<ViteDevServer> {
  return createViteServer({
    root: process.cwd(),
    // No HMR socket: this server only evaluates modules; the preview client server owns the browser socket.
    server: { middlewareMode: true, ws: false, fs: { allow: [packageDir(), process.cwd(), dirname(entryAbs)] } },
    // Own cache dir and no browser dep discovery: sharing `.vite` with the preview client server
    // re-optimizes deps under it and the browser gets 504 "Outdated Optimize Dep".
    cacheDir: resolve(process.cwd(), "node_modules/.vite/areia-timeline-loader"),
    optimizeDeps: { noDiscovery: true },
    appType: "custom",
    oxc: { jsx: { runtime: "automatic", importSource: "areia/dom" } },
    plugins: [stylex.vite({ useCSSLayers: true, dev: false, runtimeInjection: false })],
    resolve: { alias: [...sourceAliases()] },
  });
}

async function loadTimelineWith(server: ViteDevServer, entryAbs: string): Promise<AnyTimeline> {
  if (!isTimelineEntry(entryAbs)) {
    throw new TimelineEntryError(`entry must be a *.timeline.tsx or *.timeline.ts file: ${entryAbs}`);
  }
  const loaded: unknown = await server.ssrLoadModule(entryAbs);
  const candidate = typeof loaded === "object" && loaded !== null && "default" in loaded ? loaded.default : undefined;
  if (!Video.isTimeline(candidate)) {
    throw new TimelineEntryError(
      `default export is not a timeline in ${entryAbs} (expected a Timeline.define(...).make({...}) default export)`,
    );
  }
  return candidate;
}

async function loadTimeline(entryAbs: string): Promise<AnyTimeline> {
  const server = await createTimelineLoader(entryAbs);
  try {
    return await loadTimelineWith(server, entryAbs);
  } finally {
    await server.close();
  }
}

async function readParamsFile(paramsPath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(paramsPath, "utf8");
  } catch (error) {
    fail("params", error instanceof Error ? error.message : String(error));
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    fail("params", error instanceof Error ? error.message : String(error));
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

function renderLayer(manifestPath: string, outPath: string): Layer.Layer<RenderJobs> {
  return InMemory.pipe(
    Layer.provide(RenderExecutorLive),
    Layer.provide(
      Layer.mergeAll(VideoHostLive, Layer.succeed(RenderContext, { manifestPath, outPath })),
    ),
  );
}

async function freezeSnapshot(
  entry: string,
  timeline: AnyTimeline,
  encoded: Snapshot["encoded"],
  destination: string,
  codec: VideoCodec,
): Promise<string> {
  const program = freezeEntry({
    entry: resolve(entry),
    timeline: {
      name: timeline.name,
      width: timeline.resolution.width,
      height: timeline.resolution.height,
      frameRate: timeline.frameRate,
      duration: timeline.duration,
    },
    encoded,
    destination: resolve(destination),
    codec,
  });
  const frozen = await Effect.runPromise(program).catch((error: unknown): never => failTagged(error));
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

async function manifestDigest(manifestPath: string): Promise<string> {
  const bytes = await readFile(resolve(manifestPath));
  return createHash("sha256").update(bytes).digest("hex");
}

async function runRender(entry: string, paramsPath: string, out: string, replayDir: string, codec: VideoCodec): Promise<void> {
  const outAbs = resolve(out);
  const replayAbs = resolve(replayDir);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  if (existsSync(replayAbs)) fail("args", `replay directory exists: ${replayDir}`);
  const rawParams = await readParamsFile(paramsPath);
  let timeline: AnyTimeline;
  try {
    timeline = await loadTimeline(resolve(entry));
  } catch (error: unknown) {
    if (error instanceof TimelineEntryError) fail(error.stage, error.message);
    // Timeline.define/make and keyframes validation throw tagged errors while the module evaluates.
    if (typeof error === "object" && error !== null && "_tag" in error) failTagged(error);
    fail("build", error instanceof Error ? error.message : String(error));
  }
  const snapshot = await Effect.runPromise(Video.prepare(timeline, rawParams)).catch((error: unknown): never =>
    failTagged(error),
  );
  const manifestId = await freezeSnapshot(entry, timeline, snapshot.encoded, replayAbs, codec);
  await mkdir(dirname(outAbs), { recursive: true });
  const finalPath = await runJob(manifestId, join(replayAbs, "render.json"), outAbs, { _tag: "Mp4" });
  process.stdout.write(`${finalPath}\n`);
}

async function runInspect(manifestPath: string, frame: number): Promise<void> {
  const dir = dirname(resolve(manifestPath));
  const frozen = await Effect.runPromise(loadFrozen(dir)).catch((error: unknown): never => failTagged(error));
  const inspection = frozen.Video.inspectAt(frozen.snapshot, frame);
  if (isFrameOutOfRange(inspection)) {
    fail("frame", `frame ${frame} is outside 0..${frozen.manifest.timeline.duration - 1}`);
  }
  process.stdout.write(
    `${JSON.stringify({
      frame: inspection.frame,
      time: inspection.time,
      timecode: inspection.timecode,
      hash: inspection.hash,
      markers: inspection.markers,
      state: inspection.state,
      keyframes: inspection.keyframes,
      keyframeDetails: inspection.keyframeDetails,
      derived: inspection.derived,
      generators: inspection.generators,
      markerIndex: inspection.markerIndex,
      clips: inspection.clips,
    })}\n`,
  );
}

async function runReplayPng(manifestPath: string, frame: number, out: string): Promise<void> {
  const outAbs = resolve(out);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  const dir = dirname(resolve(manifestPath));
  const frozen = await Effect.runPromise(loadFrozen(dir)).catch((error: unknown): never => failTagged(error));
  const duration = frozen.manifest.timeline.duration;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= duration) {
    fail("frame", `frame ${frame} out of range for ${duration} frames`);
  }
  await mkdir(dirname(outAbs), { recursive: true });
  const manifestId = await manifestDigest(manifestPath);
  const finalPath = await runJob(manifestId, resolve(manifestPath), outAbs, { _tag: "Png", frame });
  process.stdout.write(`${finalPath}\n`);
}

async function runReplayMp4(manifestPath: string, out: string): Promise<void> {
  const outAbs = resolve(out);
  if (existsSync(outAbs)) fail("args", `output exists: ${out}`);
  const dir = dirname(resolve(manifestPath));
  await Effect.runPromise(loadFrozen(dir)).catch((error: unknown): never => failTagged(error));
  await mkdir(dirname(outAbs), { recursive: true });
  const manifestId = await manifestDigest(manifestPath);
  const finalPath = await runJob(manifestId, resolve(manifestPath), outAbs, { _tag: "Mp4" });
  process.stdout.write(`${finalPath}\n`);
}

async function runStatus(): Promise<void> {
  const pkg = JSON.parse(await readFile(join(packageDir(), "package.json"), "utf8")) as {
    readonly version?: unknown;
  };
  const version = typeof pkg.version === "string" ? pkg.version : "unknown";
  process.stdout.write(`${JSON.stringify({ ok: true, version })}\n`);
}

type SnapshotPayload =
  | { readonly revision: number; readonly encoded: unknown }
  | { readonly revision: number; readonly error: { readonly stage: string; readonly message: string } };

async function computeSnapshot(
  ssr: ViteDevServer,
  entryAbs: string,
  paramsAbs: string,
  revision: number,
): Promise<SnapshotPayload> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(paramsAbs, "utf8")) as unknown;
  } catch (error: unknown) {
    return { revision, error: { stage: "params", message: error instanceof Error ? error.message : String(error) } };
  }
  let timeline: AnyTimeline;
  try {
    timeline = await loadTimelineWith(ssr, entryAbs);
  } catch (error: unknown) {
    return { revision, error: formatFailure(error) };
  }
  try {
    const snapshot = await Effect.runPromise(Video.prepare(timeline, raw));
    return { revision, encoded: snapshot.encoded };
  } catch (error: unknown) {
    return { revision, error: formatFailure(error) };
  }
}

async function runDev(entry: string, paramsPath: string, port: number): Promise<void> {
  const entryAbs = resolve(entry);
  if (!isTimelineEntry(entryAbs)) fail("args", `dev entry must be a *.timeline.tsx or *.timeline.ts file: ${entry}`);
  const paramsAbs = resolve(paramsPath);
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
    // Browser bundle server: StyleX dev injection is fine here.
    const clientServer: ViteDevServer = yield* Effect.acquireRelease(
      Effect.promise(() =>
        createViteServer({
          root: process.cwd(),
          server: {
            middlewareMode: true,
            fs: { allow: [packageDir(), process.cwd(), dirname(entryAbs)] },
          },
          appType: "custom",
          cacheDir: resolve(process.cwd(), "node_modules/.vite/areia-preview"),
          resolve: { alias: [...sourceAliases()] },
          oxc: { jsx: { runtime: "automatic", importSource: "areia/dom" } },
          plugins: [stylex.vite({ useCSSLayers: true, dev: true, runtimeInjection: true }), previewPlugin],
        }),
      ),
      (server) => Effect.promise(() => server.close()),
    );
    // Separate SSR loader for preparation: no StyleX document injection.
    const ssr: ViteDevServer = yield* Effect.acquireRelease(
      Effect.promise(() => createTimelineLoader(entryAbs)),
      (server) => Effect.promise(() => server.close()),
    );
    let revision = 0;
    let current: SnapshotPayload = { revision, error: { stage: "job", message: "preparing" } };
    const refresh = async (): Promise<void> => {
      revision += 1;
      const next = await computeSnapshot(ssr, entryAbs, paramsAbs, revision);
      if (next.revision >= current.revision) current = next;
      try {
        clientServer.ws.send({ type: "custom", event: "areia:snapshot" });
      } catch {
        // Client server is shutting down; the payload stays cached for nobody.
      }
    };
    yield* Effect.promise(() => refresh());
    const onModuleChange = (): void => {
      void ssr.moduleGraph.invalidateAll();
      void refresh();
    };
    ssr.watcher.on("change", onModuleChange);
    yield* Effect.addFinalizer(() => Effect.sync(() => ssr.watcher.off("change", onModuleChange)));
    const paramsDir = dirname(paramsAbs);
    const paramsBase = basename(paramsAbs);
    const paramsWatcher = watch(paramsDir, (_event, filename) => {
      if (filename === null || filename === paramsBase) void refresh();
    });
    yield* Effect.addFinalizer(() => Effect.sync(() => paramsWatcher.close()));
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
            if (req.method === "GET" && url.pathname === "/__areia/snapshot") {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify(current));
              return;
            }
            clientServer.middlewares(req, res, () => {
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
      await runDev(parsed.entry, parsed.params, parsed.port);
      break;
    case "Render":
      await runRender(parsed.entry, parsed.params, parsed.out, parsed.replayDir, parsed.codec);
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
    case "Status":
      await runStatus();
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
