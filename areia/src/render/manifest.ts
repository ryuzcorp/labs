import { readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Context, Effect } from "effect";
import type { BuildFailed } from "./errors.ts";
import { ManifestInvalid } from "./errors.ts";

export interface RenderManifestV1 {
  readonly version: 1;
  readonly composition: {
    readonly id: string;
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly durationInFrames: number;
  };
  readonly input: unknown;
  readonly entries: { readonly html: string; readonly js: string };
  readonly files: readonly { readonly path: string; readonly sha256: string }[];
  readonly renderer: {
    readonly areia: string;
    readonly playwright: string;
    readonly chromium: string;
    readonly capture: {
      readonly locale: "en-US";
      readonly timezone: "UTC";
      readonly deviceScaleFactor: 1;
      readonly colorScheme: "light";
      readonly reducedMotion: "reduce";
    };
  };
  readonly encoding: {
    readonly ffmpeg: string;
    readonly codec: "libx264";
    readonly pixelFormat: "yuv420p";
    readonly fps: number;
    readonly width: number;
    readonly height: number;
    readonly frames: number;
  };
}

/** Structural view of a prepared composition, satisfied by `Prepared` from `../composition.ts`. */
export interface FreezePrepared {
  readonly composition: {
    readonly id: string;
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly durationInFrames: number;
  };
  readonly encodedInput: unknown;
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
  readonly composition: RenderManifestV1["composition"];
  readonly input: unknown;
  readonly entries: RenderManifestV1["entries"];
  readonly files: RenderManifestV1["files"];
  readonly renderer: RenderManifestV1["renderer"];
  readonly encoding: RenderManifestV1["encoding"];
}): RenderManifestV1 {
  return {
    version: 1,
    composition: parts.composition,
    input: parts.input,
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
  manifest: RenderManifestV1,
): Promise<{ readonly id: string; readonly manifestPath: string }> {
  const bytes = Buffer.from(JSON.stringify(manifest), "utf8");
  const id = sha256Hex(bytes);
  const manifestPath = join(directory, "render.json");
  await writeFile(manifestPath, bytes);
  return { id, manifestPath };
}

interface VerifiedManifest {
  readonly manifest: RenderManifestV1;
  readonly directory: string;
}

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
    readonly entries?: unknown;
    readonly files?: unknown;
  };
  if (m.version !== 1) {
    failInvalid(`unsupported manifest version: ${String(m.version)}`);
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
  return { manifest: parsed as RenderManifestV1, directory };
}

function asManifestInvalid(error: unknown, fallback: string): ManifestInvalid {
  if (error instanceof ManifestInvalid) return error;
  return new ManifestInvalid({ message: error instanceof Error ? error.message : fallback });
}

/**
 * Verify `render.json`: version, entry listing, bundle containment (including
 * symlink escape), and sha256 of every file. Never imports bundled code.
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
export class ManifestStore extends Context.Service<ManifestStore, {
  readonly freeze: (input: {
    readonly entry: string;
    readonly prepared: FreezePrepared;
    readonly destination: string;
  }) => Effect.Effect<{ readonly id: string; readonly manifestPath: string }, BuildFailed | ManifestInvalid>;
  readonly verify: (renderJsonPath: string) => Effect.Effect<RenderManifestV1, ManifestInvalid>;
}>()("areia/ManifestStore") {}
