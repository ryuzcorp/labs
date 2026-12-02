import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { dirname } from "node:path";
import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect/Scope";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { CaptureFailed, EncodingFailed, ManifestInvalid } from "./errors.ts";
import { serveBundle } from "./serve.ts";
import { verifyManifest } from "./manifest.ts";
import type { RenderManifestV4 } from "./manifest.ts";
import type { VideoCodec } from "../export/index.ts";
import { trackPartial } from "./interrupt.ts";

/**
 * The Node side of the isomorphic export pipeline. The frozen browser bundle
 * (`bundle/index.html`) owns rendering and WebCodecs encoding; this host
 * serves it over `http://127.0.0.1:<port>`, collects MP4 bytes through an
 * exposed chunk writer, and manages the `<out>.partial` file lifecycle.
 */
export class VideoHost extends Context.Service<VideoHost, {
  /** Encodes with the codec, bitrate and container recorded in `render.json`. */
  readonly exportMp4: (input: {
    readonly manifestPath: string;
    readonly outPath: string;
  }) => Effect.Effect<string, CaptureFailed | EncodingFailed | ManifestInvalid>;
  readonly renderStill: (input: {
    readonly manifestPath: string;
    readonly frame: number;
    readonly outPath: string;
  }) => Effect.Effect<string, CaptureFailed | ManifestInvalid>;
}>()("areia/VideoHost") {}

/**
 * Playwright reports page rejections as `page.evaluate: Error: <message>` followed by the
 * page stack. Keep only the message: stage-prefixed CLI output stays one line.
 */
function pageErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const firstLine = raw.split("\n", 1)[0] ?? raw;
  return firstLine.replace(/^(?:page\.)?evaluate:\s*/, "").replace(/^Error:\s*/, "");
}

function toCaptureFailed(error: unknown, what: string): CaptureFailed {
  return new CaptureFailed({ message: `${what}: ${pageErrorMessage(error)}` });
}

interface AreiaWindow {
  readonly __areia?: {
    readonly ready: Promise<void>;
    readonly exportVideo: (args: {
      readonly checksums: readonly string[];
      readonly settings: { readonly codec: VideoCodec; readonly bitrate: number; readonly container: string };
    }) => Promise<unknown>;
    readonly renderStill: (frame: number) => Promise<string>;
  };
}

interface HostPage {
  readonly page: Page;
  readonly manifest: RenderManifestV4;
  readonly directory: string;
}

/** Serve the verified bundle and open a page on it. Caller owns the scope. */
function openBundlePage(
  manifest: RenderManifestV4,
  directory: string,
): Effect.Effect<HostPage, CaptureFailed, Scope> {
  return Effect.gen(function* () {
    const origin = yield* serveBundle(directory, manifest);
    const browser: Browser = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => chromium.launch(),
        catch: (error) => toCaptureFailed(error, "chromium launch failed"),
      }),
      (launched) => Effect.promise(() => launched.close()),
    );
    const context = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () =>
          browser.newContext({
            viewport: { width: manifest.timeline.width, height: manifest.timeline.height },
            deviceScaleFactor: 1,
            locale: "en-US",
            timezoneId: "UTC",
            colorScheme: "light",
            reducedMotion: "reduce",
          }),
        catch: (error) => toCaptureFailed(error, "chromium context failed"),
      }),
      (created) => Effect.promise(() => created.close()),
    );
    const page: Page = yield* Effect.tryPromise({
      try: () => context.newPage(),
      catch: (error) => toCaptureFailed(error, "chromium page failed"),
    });
    yield* Effect.tryPromise({
      try: () => page.addInitScript(`window.__areiaInput = ${JSON.stringify(manifest.input)};`),
      catch: (error) => toCaptureFailed(error, "addInitScript failed"),
    });
    const url = `${origin}/${manifest.entries.html}`;
    const response = yield* Effect.tryPromise({
      try: () => page.goto(url),
      catch: (error) => toCaptureFailed(error, `goto failed: ${url}`),
    });
    if (response === null || !response.ok()) {
      return yield* new CaptureFailed({ message: `goto failed: ${url}` });
    }
    yield* Effect.tryPromise({
      try: () =>
        page.waitForFunction(() => (window as unknown as AreiaWindow).__areia !== undefined, null, {
          timeout: 30_000,
        }),
      catch: (error) => toCaptureFailed(error, "bundle did not expose window.__areia"),
    });
    yield* Effect.tryPromise({
      try: () => page.evaluate(() => (window as unknown as AreiaWindow).__areia?.ready),
      catch: (error) => toCaptureFailed(error, "bundle ready failed"),
    });
    return { page, manifest, directory };
  });
}

/**
 * Map an `__areia.exportVideo` rejection to a host error. The browser entry
 * rethrows codec problems with an `ExportUnsupported:` prefix; page errors,
 * renderer failures and per-frame hash mismatches stay `CaptureFailed`.
 */
function toExportError(error: unknown): CaptureFailed | EncodingFailed {
  const message = pageErrorMessage(error);
  if (/ExportUnsupported/i.test(message)) {
    return new EncodingFailed({ message });
  }
  return new CaptureFailed({ message });
}

function exportInto(host: HostPage, outPath: string): Effect.Effect<string, CaptureFailed | EncodingFailed> {
  return Effect.gen(function* () {
    const { page, manifest } = host;
    const partial = `${outPath}.partial`;
    yield* Effect.tryPromise({
      try: () => rm(partial, { force: true }),
      catch: (error) => toCaptureFailed(error, "cannot clear partial output"),
    });
    let handle: FileHandle | undefined;
    try {
      handle = yield* Effect.tryPromise({
        try: () => open(partial, "w"),
        catch: (error) => toCaptureFailed(error, "cannot open partial output"),
      });
      const file = handle;
      const untrack = trackPartial(partial);
      try {
        yield* Effect.tryPromise({
          try: () =>
            page.exposeFunction("__areiaWrite", async (base64: string, position: number): Promise<void> => {
              const bytes = Buffer.from(base64, "base64");
              await file.write(bytes, 0, bytes.length, position);
            }),
          catch: (error) => toCaptureFailed(error, "exposeFunction __areiaWrite failed"),
        });
        yield* Effect.tryPromise({
          try: () => page.exposeFunction("__areiaProgress", (): void => undefined),
          catch: (error) => toCaptureFailed(error, "exposeFunction __areiaProgress failed"),
        });
        yield* Effect.tryPromise({
          try: () =>
            page.evaluate(
              (args: {
                readonly checksums: readonly string[];
                readonly settings: { readonly codec: VideoCodec; readonly bitrate: number; readonly container: string };
              }): Promise<unknown> =>
                (window as unknown as AreiaWindow).__areia?.exportVideo(args) ??
                Promise.reject(new Error("window.__areia missing")),
              {
                checksums: manifest.checksums,
                settings: {
                  codec: manifest.encoding.codec,
                  bitrate: manifest.encoding.bitrate,
                  container: manifest.encoding.container,
                },
              },
            ),
          catch: (error) => toExportError(error),
        });
      } finally {
        untrack();
      }
      yield* Effect.tryPromise({
        try: () => file.close(),
        catch: (error) => toCaptureFailed(error, "cannot close partial output"),
      });
      handle = undefined;
      yield* Effect.tryPromise({
        try: async () => {
          await mkdir(dirname(outPath), { recursive: true });
          await rename(partial, outPath);
        },
        catch: (error) => toCaptureFailed(error, "cannot finalize output"),
      });
      return outPath;
    } finally {
      if (handle !== undefined) {
        const openHandle = handle;
        yield* Effect.promise(() => openHandle.close().catch(() => undefined));
        yield* Effect.promise(() => rm(partial, { force: true }).catch(() => undefined));
      }
    }
  });
}

function stillInto(host: HostPage, frame: number, outPath: string): Effect.Effect<string, CaptureFailed> {
  return Effect.gen(function* () {
    const { page, manifest } = host;
    const duration = manifest.timeline.duration;
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= duration) {
      return yield* new CaptureFailed({ message: `frame ${frame} is outside 0..${duration - 1}` });
    }
    const base64: unknown = yield* Effect.tryPromise({
      try: (): Promise<unknown> =>
        page.evaluate(
          (index: number): Promise<string> =>
            (window as unknown as AreiaWindow).__areia?.renderStill(index) ??
            Promise.reject(new Error("window.__areia missing")),
          frame,
        ),
      catch: (error) => toCaptureFailed(error, `renderStill(${frame}) failed`),
    });
    if (typeof base64 !== "string") {
      return yield* new CaptureFailed({ message: `renderStill(${frame}) returned a non-string payload` });
    }
    yield* Effect.tryPromise({
      try: async () => {
        await mkdir(dirname(outPath), { recursive: true });
        await writeFile(outPath, Buffer.from(base64, "base64"));
      },
      catch: (error) => toCaptureFailed(error, `cannot write png: ${outPath}`),
    });
    return outPath;
  });
}

export const VideoHostLive = Layer.effect(
  VideoHost,
  Effect.succeed({
    exportMp4: (input: { readonly manifestPath: string; readonly outPath: string }) =>
      Effect.gen(function* () {
        // Hashes are verified before any bundled code is loaded by the browser.
        const verified = yield* verifyManifest(input.manifestPath);
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* openBundlePage(verified.manifest, verified.directory);
            return yield* exportInto(host, input.outPath);
          }),
        );
      }),
    renderStill: (input: { readonly manifestPath: string; readonly frame: number; readonly outPath: string }) =>
      Effect.gen(function* () {
        const verified = yield* verifyManifest(input.manifestPath);
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const host = yield* openBundlePage(verified.manifest, verified.directory);
            return yield* stillInto(host, input.frame, input.outPath);
          }),
        );
      }),
  }),
);
