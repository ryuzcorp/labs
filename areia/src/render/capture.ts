import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Context, Effect, Layer } from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { CaptureFailed } from "./errors.ts";
import { ManifestInvalid } from "./errors.ts";
import { serveBundle } from "./serve.ts";
import { verifyManifest } from "./manifest.ts";
import type { RenderManifestV3 } from "./manifest.ts";

export interface CaptureFramesInput {
  readonly manifestPath: string;
  readonly frames: readonly number[];
  readonly outDir: string;
}

export class FrameCapture extends Context.Service<FrameCapture, {
  readonly captureFrames: (
    input: CaptureFramesInput,
  ) => Effect.Effect<readonly string[], CaptureFailed | ManifestInvalid>;
}>()("areia/FrameCapture") {}

function toCaptureFailed(error: unknown, what: string): CaptureFailed {
  return new CaptureFailed({ message: `${what}: ${error instanceof Error ? error.message : String(error)}` });
}

interface AreiaWindow {
  readonly __areia?: {
    readonly renderFrame: (index: number) => Promise<string>;
  };
}

function captureInto(
  manifest: RenderManifestV3,
  directory: string,
  frames: readonly number[],
  outDir: string,
): Effect.Effect<readonly string[], CaptureFailed> {
  return Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: () => mkdir(outDir, { recursive: true }),
      catch: (error) => toCaptureFailed(error, "cannot create frames directory"),
    });
    return yield* Effect.scoped(
      Effect.gen(function* () {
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
        const paths: string[] = [];
        for (const frame of frames) {
          const hash: unknown = yield* Effect.tryPromise({
            try: (): Promise<unknown> =>
              page.evaluate(
                (index: number): Promise<string> =>
                  (window as unknown as AreiaWindow).__areia?.renderFrame(index) ??
                  Promise.reject(new Error("window.__areia missing")),
                frame,
              ),
            catch: (error) => toCaptureFailed(error, `renderFrame(${frame}) failed`),
          });
          if (typeof hash !== "string") {
            return yield* new CaptureFailed({ message: `renderFrame(${frame}) returned a non-string hash` });
          }
          const expected = manifest.checksums[frame];
          if (expected === undefined) {
            return yield* new CaptureFailed({ message: `frame ${frame} is outside timeline.duration ${manifest.timeline.duration}` });
          }
          if (hash !== expected) {
            return yield* new CaptureFailed({
              message: `sample hash mismatch at frame ${frame}: expected ${expected}, got ${hash}`,
            });
          }
          const path = join(outDir, `frame-${String(frame).padStart(4, "0")}.png`);
          yield* Effect.tryPromise({
            try: () => page.screenshot({ type: "png", path }).then(() => undefined),
            catch: (error) => toCaptureFailed(error, `screenshot(${frame}) failed`),
          });
          paths.push(path);
        }
        return paths;
      }),
    );
  });
}

export const FrameCaptureLive = Layer.effect(
  FrameCapture,
  Effect.succeed({
    captureFrames: (input: CaptureFramesInput) =>
      Effect.gen(function* () {
        // Hashes are verified before any bundled code is loaded by the browser.
        const verified = yield* verifyManifest(input.manifestPath);
        return yield* captureInto(verified.manifest, verified.directory, input.frames, input.outDir);
      }),
  }),
);
