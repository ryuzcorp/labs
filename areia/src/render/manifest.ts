import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { Context, Effect } from "effect";
import type { AnyTimeline, Snapshot } from "../index.ts";
import { isTimeline, type Video } from "../video.ts";
import type { BuildFailed } from "./errors.ts";
import type { FreezeInput } from "./build.ts";
import { ManifestInvalid } from "./errors.ts";

export interface TimelineMeta {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly frameRate: number;
  readonly duration: number;
}

export interface ManifestInput {
  readonly params: unknown;
  readonly prepared: Readonly<Record<string, unknown>>;
}

export interface RenderManifestV4 {
  readonly version: 4;
  readonly timeline: TimelineMeta;
  readonly input: ManifestInput;
  readonly checksums: readonly string[];
  readonly entries: { readonly html: string; readonly js: string };
  readonly files: readonly { readonly path: string; readonly sha256: string }[];
  readonly renderer: {
    readonly areia: string;
    readonly playwright: string;
    readonly chromium: string;
    readonly id: "html-canvas";
    readonly capture: {
      readonly locale: "en-US";
      readonly timezone: "UTC";
      readonly deviceScaleFactor: 1;
    };
  };
  readonly encoding: {
    readonly encoder: "webcodecs";
    readonly codec: "avc" | "vp9" | "av1";
    readonly bitrate: number;
    readonly container: "mp4" | "webm";
    readonly frameRate: number;
    readonly width: number;
    readonly height: number;
    readonly frames: number;
  };
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Every regular file under `bundleDir`, as sorted POSIX paths relative to it. */
export async function collectBundleFiles(bundleDir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        out.push(relative(bundleDir, full).split(sep).join("/"));
      }
    }
  };
  await walk(bundleDir);
  out.sort();
  return out;
}

export async function hashBundleFile(bundleDir: string, rel: string): Promise<string> {
  const bytes = await readFile(join(bundleDir, ...rel.split("/")));
  return sha256Hex(bytes);
}

function failInvalid(message: string): never {
  throw new ManifestInvalid({ message });
}

/** Manifest object with keys inserted in canonical (interface) order. */
export function buildManifestObject(parts: {
  readonly timeline: RenderManifestV4["timeline"];
  readonly input: RenderManifestV4["input"];
  readonly checksums: RenderManifestV4["checksums"];
  readonly entries: RenderManifestV4["entries"];
  readonly files: RenderManifestV4["files"];
  readonly renderer: RenderManifestV4["renderer"];
  readonly encoding: RenderManifestV4["encoding"];
}): RenderManifestV4 {
  return {
    version: 4,
    timeline: parts.timeline,
    input: parts.input,
    checksums: parts.checksums,
    entries: parts.entries,
    files: parts.files,
    renderer: parts.renderer,
    encoding: parts.encoding,
  };
}

/**
 * Serialize `manifest` canonically (`JSON.stringify` in key order), write it to
 * `<directory>/render.json`, and return the sha256 id of the exact bytes written.
 */
export async function writeManifestFile(
  directory: string,
  manifest: RenderManifestV4,
): Promise<{ readonly id: string; readonly manifestPath: string }> {
  const bytes = Buffer.from(JSON.stringify(manifest), "utf8");
  const id = sha256Hex(bytes);
  const manifestPath = join(directory, "render.json");
  await writeFile(manifestPath, bytes);
  return { id, manifestPath };
}

interface VerifiedManifest {
  readonly manifest: RenderManifestV4;
  readonly directory: string;
}

const HEX_RE = /^[0-9a-fA-F]+$/;

async function loadVerified(renderJsonPath: string): Promise<VerifiedManifest> {
  const absolute = resolve(renderJsonPath);
  let text: string;
  try {
    text = await readFile(absolute, "utf8");
  } catch {
    failInvalid(`cannot read manifest: ${renderJsonPath}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text!);
  } catch {
    failInvalid(`invalid JSON: ${renderJsonPath}`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    failInvalid(`invalid manifest: ${renderJsonPath}`);
  }
  const m = parsed as {
    readonly version?: unknown;
    readonly timeline?: unknown;
    readonly input?: unknown;
    readonly checksums?: unknown;
    readonly entries?: unknown;
    readonly files?: unknown;
    readonly renderer?: unknown;
    readonly encoding?: unknown;
  };
  if (m.version !== 4) {
    failInvalid(`unsupported manifest version: ${String(m.version)}`);
  }
  const timeline = m.timeline as {
    readonly name?: unknown;
    readonly width?: unknown;
    readonly height?: unknown;
    readonly frameRate?: unknown;
    readonly duration?: unknown;
  } | null;
  if (typeof timeline !== "object" || timeline === null) {
    failInvalid(`manifest timeline must be an object: ${renderJsonPath}`);
  }
  if (typeof timeline.name !== "string" || timeline.name === "") {
    failInvalid(`manifest timeline.name must be a non-empty string: ${renderJsonPath}`);
  }
  for (const key of ["width", "height", "frameRate", "duration"] as const) {
    if (typeof timeline[key] !== "number" || !Number.isFinite(timeline[key])) {
      failInvalid(`manifest timeline.${key} must be a number: ${renderJsonPath}`);
    }
  }
  const duration = timeline.duration as number;
  if (!Number.isSafeInteger(duration) || duration < 0) {
    failInvalid(`manifest timeline.duration must be a nonnegative safe integer: ${renderJsonPath}`);
  }
  const input = m.input as { readonly params?: unknown; readonly prepared?: unknown } | null;
  if (typeof input !== "object" || input === null || !("params" in input)) {
    failInvalid(`manifest input must be an object with params: ${renderJsonPath}`);
  }
  if (typeof input.prepared !== "object" || input.prepared === null || Array.isArray(input.prepared)) {
    failInvalid(`manifest input.prepared must be an object: ${renderJsonPath}`);
  }
  if (!Array.isArray(m.checksums)) {
    failInvalid(`manifest checksums must be an array: ${renderJsonPath}`);
  }
  if (m.checksums.length !== duration) {
    failInvalid(
      `manifest checksums length ${String(m.checksums.length)} does not match timeline.duration ${String(duration)}: ${renderJsonPath}`,
    );
  }
  for (const checksum of m.checksums) {
    if (typeof checksum !== "string" || !HEX_RE.test(checksum)) {
      failInvalid(`manifest checksums must all be hex strings: ${renderJsonPath}`);
    }
  }
  const entries = m.entries as { readonly html?: unknown; readonly js?: unknown } | null;
  if (
    typeof entries !== "object" ||
    entries === null ||
    typeof entries.html !== "string" ||
    typeof entries.js !== "string"
  ) {
    failInvalid(`manifest entries must list html and js: ${renderJsonPath}`);
  }
  if (!Array.isArray(m.files)) {
    failInvalid(`manifest files must be an array: ${renderJsonPath}`);
  }
  const files = m.files as readonly { readonly path?: unknown; readonly sha256?: unknown }[];
  const listed = new Set<string>();
  for (const f of files) {
    if (typeof f !== "object" || f === null || typeof f.path !== "string" || typeof f.sha256 !== "string") {
      failInvalid(`manifest file entries must have path and sha256: ${renderJsonPath}`);
    }
    listed.add(f.path);
  }
  if (!listed.has(entries.html) || !listed.has(entries.js)) {
    failInvalid(`manifest entries must be listed in files: ${renderJsonPath}`);
  }
  const renderer = m.renderer as {
    readonly areia?: unknown;
    readonly playwright?: unknown;
    readonly chromium?: unknown;
    readonly id?: unknown;
    readonly capture?: unknown;
  } | null;
  if (typeof renderer !== "object" || renderer === null) {
    failInvalid(`manifest renderer must be an object: ${renderJsonPath}`);
  }
  for (const key of ["areia", "playwright", "chromium"] as const) {
    if (typeof renderer[key] !== "string" || renderer[key] === "") {
      failInvalid(`manifest renderer.${key} must be a non-empty string: ${renderJsonPath}`);
    }
  }
  if (renderer.id !== "html-canvas") {
    failInvalid(`manifest renderer.id must be "html-canvas": ${renderJsonPath}`);
  }
  const capture = renderer.capture as {
    readonly locale?: unknown;
    readonly timezone?: unknown;
    readonly deviceScaleFactor?: unknown;
  } | null;
  if (
    typeof capture !== "object" ||
    capture === null ||
    capture.locale !== "en-US" ||
    capture.timezone !== "UTC" ||
    capture.deviceScaleFactor !== 1
  ) {
    failInvalid(`manifest renderer.capture must be { locale: "en-US", timezone: "UTC", deviceScaleFactor: 1 }: ${renderJsonPath}`);
  }
  const encoding = m.encoding as {
    readonly encoder?: unknown;
    readonly codec?: unknown;
    readonly bitrate?: unknown;
    readonly container?: unknown;
    readonly frameRate?: unknown;
    readonly width?: unknown;
    readonly height?: unknown;
    readonly frames?: unknown;
  } | null;
  if (typeof encoding !== "object" || encoding === null) {
    failInvalid(`manifest encoding must be an object: ${renderJsonPath}`);
  }
  if (encoding.encoder !== "webcodecs") {
    failInvalid(`manifest encoding.encoder must be "webcodecs": ${renderJsonPath}`);
  }
  if (encoding.codec !== "avc" && encoding.codec !== "vp9" && encoding.codec !== "av1") {
    failInvalid(`manifest encoding.codec must be avc, vp9 or av1: ${renderJsonPath}`);
  }
  if (typeof encoding.bitrate !== "number" || !Number.isFinite(encoding.bitrate) || encoding.bitrate <= 0) {
    failInvalid(`manifest encoding.bitrate must be a positive number: ${renderJsonPath}`);
  }
  if (encoding.container !== "mp4" && encoding.container !== "webm") {
    failInvalid(`manifest encoding.container must be mp4 or webm: ${renderJsonPath}`);
  }
  for (const key of ["frameRate", "width", "height", "frames"] as const) {
    if (typeof encoding[key] !== "number" || !Number.isFinite(encoding[key])) {
      failInvalid(`manifest encoding.${key} must be a number: ${renderJsonPath}`);
    }
  }
  if (encoding.frames !== duration) {
    failInvalid(`manifest encoding.frames ${String(encoding.frames)} does not match timeline.duration ${String(duration)}: ${renderJsonPath}`);
  }

  const directory = dirname(absolute);
  const bundleDir = join(directory, "bundle");
  let bundleReal: string;
  try {
    bundleReal = await realpath(bundleDir);
  } catch {
    failInvalid(`manifest bundle missing: ${bundleDir}`);
  }
  const bundlePrefix = bundleReal + sep;
  for (const f of files) {
    const rel = f.path as string;
    if (
      rel === "" ||
      isAbsolute(rel) ||
      rel.includes("\\") ||
      rel.split("/").includes("..") ||
      rel.split("/").includes(".")
    ) {
      failInvalid(`manifest file path escapes bundle: ${rel}`);
    }
    // Hashes are verified before loading any bundled code (capture/serve/import).
    const lexical = resolve(directory, ...rel.split("/"));
    if (!lexical.startsWith(bundleDir + sep)) {
      failInvalid(`manifest file path escapes bundle: ${rel}`);
    }
    let targetReal: string;
    try {
      await stat(lexical);
      targetReal = await realpath(lexical);
    } catch {
      failInvalid(`manifest file missing: ${rel}`);
    }
    if (targetReal !== bundleReal && !targetReal.startsWith(bundlePrefix)) {
      failInvalid(`manifest file escapes bundle via symlink: ${rel}`);
    }
    const bytes = await readFile(lexical);
    if (sha256Hex(bytes) !== (f.sha256 as string)) {
      failInvalid(`manifest hash mismatch: ${rel}`);
    }
  }
  return { manifest: parsed as RenderManifestV4, directory };
}

function asManifestInvalid(error: unknown, fallback: string): ManifestInvalid {
  if (error instanceof ManifestInvalid) return error;
  return new ManifestInvalid({ message: error instanceof Error ? error.message : fallback });
}

/**
 * Verify `render.json`: version, timeline, input, checksums, entry listing, bundle
 * containment (including symlink escape), and sha256 of every file. Never
 * imports bundled code.
 */
export function verifyManifest(
  renderJsonPath: string,
): Effect.Effect<VerifiedManifest, ManifestInvalid> {
  return Effect.tryPromise({
    try: () => loadVerified(renderJsonPath),
    catch: (error) => asManifestInvalid(error, `invalid manifest: ${renderJsonPath}`),
  });
}

/** Verify `<dir>/render.json`. Pure: no service requirements. */
export function verifyDirectory(dir: string): Effect.Effect<VerifiedManifest, ManifestInvalid> {
  return verifyManifest(join(dir, "render.json"));
}

/** The frozen `bundle/headless.mjs` exports its own copy of the core `Video` runtime. */
export type FrozenVideoApi = typeof Video;

export interface LoadedFrozen {
  readonly manifest: RenderManifestV4;
  readonly timeline: AnyTimeline;
  readonly Video: FrozenVideoApi;
  readonly snapshot: Snapshot<AnyTimeline>;
}

const VIDEO_KEYS = ["restore", "checksums", "render", "frameAt", "inspectAt", "hash"] as const;

const isFrozenVideo = (value: unknown): value is FrozenVideoApi =>
  typeof value === "object" &&
  value !== null &&
  VIDEO_KEYS.every((key) => key in value && typeof Reflect.get(value, key) === "function");

export interface FrozenModule {
  readonly timeline: AnyTimeline;
  readonly Video: FrozenVideoApi;
}

/** Narrow an imported frozen bundle to its timeline and `Video` API. Throws ManifestInvalid. */
export function coerceFrozenModule(mod: unknown, source: string): FrozenModule {
  if (typeof mod !== "object" || mod === null) {
    throw new ManifestInvalid({ message: `frozen bundle has no exports: ${source}` });
  }
  const timeline = "default" in mod ? mod.default : undefined;
  if (!isTimeline(timeline)) {
    throw new ManifestInvalid({ message: `frozen bundle has no default timeline export: ${source}` });
  }
  const video = "Video" in mod ? mod.Video : undefined;
  if (!isFrozenVideo(video)) {
    throw new ManifestInvalid({ message: `frozen bundle does not export the Video runtime: ${source}` });
  }
  return { timeline, Video: video };
}

/**
 * Verify `<dir>/render.json`, import its frozen `bundle/headless.mjs`, restore
 * the snapshot from the manifest input, and recompute every frame's sample hash
 * with the frozen evaluator. Used by `inspect` and `replay`.
 */
export function loadFrozen(dir: string): Effect.Effect<LoadedFrozen, ManifestInvalid> {
  return Effect.gen(function* () {
    const verified = yield* verifyManifest(join(dir, "render.json"));
    const headlessPath = join(verified.directory, ...verified.manifest.entries.js.split("/"));
    const mod = yield* Effect.tryPromise({
      // Dynamic import: the frozen bundle is selected at runtime by the
      // manifest being loaded, so it cannot be a static import.
      try: (): Promise<unknown> => import(pathToFileURL(headlessPath).href),
      catch: (error) =>
        new ManifestInvalid({
          message: `cannot import frozen bundle ${verified.manifest.entries.js}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        }),
    });
    const frozen = yield* Effect.try({
      try: () => coerceFrozenModule(mod, headlessPath),
      catch: (error) => asManifestInvalid(error, `invalid frozen bundle: ${headlessPath}`),
    });
    const snapshot = yield* frozen.Video.restore(frozen.timeline, verified.manifest.input).pipe(
      Effect.mapError((error) => asManifestInvalid(error, `cannot restore frozen snapshot: ${headlessPath}`)),
    );
    const actual = yield* Effect.try({
      try: () => frozen.Video.checksums(snapshot),
      catch: (error) => asManifestInvalid(error, `frozen evaluator failed: ${headlessPath}`),
    });
    const expected = verified.manifest.checksums;
    const drift = expected.findIndex((hash, frame) => actual[frame] !== hash);
    if (drift !== -1) {
      return yield* new ManifestInvalid({
        message: `sample hash mismatch at frame ${drift}: expected ${expected[drift]}, got ${String(actual[drift])}`,
      });
    }
    return { manifest: verified.manifest, timeline: frozen.timeline, Video: frozen.Video, snapshot };
  });
}

export class ManifestStore extends Context.Service<ManifestStore, {
  readonly freeze: (input: FreezeInput) => Effect.Effect<
    { readonly id: string; readonly manifestPath: string },
    BuildFailed | ManifestInvalid
  >;
  readonly verify: (renderJsonPath: string) => Effect.Effect<RenderManifestV4, ManifestInvalid>;
  readonly read: (dir: string) => Effect.Effect<RenderManifestV4, ManifestInvalid>;
}>()("areia/ManifestStore") {}
