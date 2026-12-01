import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Context, Effect, Layer } from "effect";
import { RenderExecutor, RenderJobFailed } from "../alchemy/index.ts";
import { FrameCapture } from "./capture.ts";
import { Encoder } from "./encode.ts";
import { verifyManifest } from "./manifest.ts";
import { trackFrameDir } from "./interrupt.ts";

/**
 * Per-invocation render locations, set by the CLI layer: the frozen
 * `render.json` to replay and the output file to write.
 */
export class RenderContext extends Context.Service<RenderContext, {
  readonly manifestPath: string;
  readonly outPath: string;
}>()("areia/RenderContext") {}

function toJobFailed(error: { readonly _tag: string; readonly message: string }, stage: string): RenderJobFailed {
  return new RenderJobFailed({ stage, summary: error.message });
}

export const RenderExecutorLive = Layer.effect(
  RenderExecutor,
  Effect.gen(function* () {
    const capture = yield* FrameCapture;
    const encoder = yield* Encoder;
    const ctx = yield* RenderContext;
    return {
      execute: (request) =>
        Effect.gen(function* () {
          const target = request.target as {
            readonly _tag: "Mp4" | "Png";
            readonly frame?: number;
          };
          const preexistingStage = target._tag === "Png" ? "capture" : "encoding";
          if (existsSync(ctx.outPath)) {
            return yield* new RenderJobFailed({ stage: preexistingStage, summary: `output exists: ${ctx.outPath}` });
          }
          const verified = yield* verifyManifest(ctx.manifestPath).pipe(
            Effect.mapError((error) => toJobFailed(error, "manifest")),
          );
          const manifest = verified.manifest;
          const framesDir = yield* Effect.tryPromise({
            try: () => mkdtemp(join(tmpdir(), "areia-frames-")),
            catch: (error) =>
              new RenderJobFailed({
                stage: "capture",
                summary: `cannot create frames directory: ${
                  error instanceof Error ? error.message : String(error)
                }`,
              }),
          });
          // Frame files are a caller-owned temp dir: always delete it.
          // The exit hook covers abrupt exits (SIGINT) that beat finalizers.
          const untrackFrames = trackFrameDir(framesDir);
          const cleanup = Effect.gen(function* () {
            yield* Effect.promise(() => rm(framesDir, { recursive: true, force: true })).pipe(Effect.ignore);
            yield* Effect.sync(() => untrackFrames());
          });
          const captureFrames = (frames: readonly number[]): Effect.Effect<readonly string[], RenderJobFailed> =>
            capture
              .captureFrames({ manifestPath: ctx.manifestPath, frames, outDir: framesDir })
              .pipe(
                Effect.mapError((error) =>
                  toJobFailed(error, error._tag === "ManifestInvalid" ? "manifest" : "capture")
                ),
              );
          if (target._tag === "Png") {
            return yield* Effect.gen(function* () {
              const paths = yield* captureFrames([target.frame ?? 0]);
              yield* Effect.tryPromise({
                try: async () => {
                  await mkdir(dirname(ctx.outPath), { recursive: true });
                  await copyFile(paths[0], ctx.outPath);
                },
                catch: (error) =>
                  new RenderJobFailed({
                    stage: "capture",
                    summary: `cannot write png: ${error instanceof Error ? error.message : String(error)}`,
                  }),
              });
              return { path: ctx.outPath };
            }).pipe(Effect.ensuring(cleanup));
          }
          return yield* Effect.gen(function* () {
            const duration = manifest.composition.durationInFrames;
            yield* captureFrames(Array.from({ length: duration }, (_, index) => index));
            yield* encoder
              .encodeMp4({
                framesDir,
                fps: manifest.composition.fps,
                frameCount: duration,
                outPath: ctx.outPath,
              })
              .pipe(Effect.mapError((error) => toJobFailed(error, "encoding")));
            return { path: ctx.outPath };
          }).pipe(Effect.ensuring(cleanup));
        }),
    };
  }),
);
