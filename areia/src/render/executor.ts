import { existsSync } from "node:fs";
import { Context, Effect, Layer } from "effect";
import { RenderExecutor, RenderJobFailed } from "../alchemy/index.ts";
import { verifyManifest } from "./manifest.ts";
import { VideoHost } from "./host.ts";

/**
 * Per-invocation render locations, set by the CLI layer: the frozen
 * `render.json` to replay and the output file to write. Encoding settings come
 * from the manifest, so a replay reproduces the recorded codec.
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
    const host = yield* VideoHost;
    const ctx = yield* RenderContext;
    return {
      execute: (request) =>
        Effect.gen(function* () {
          const target = request.target as { readonly _tag: "Mp4" | "Png"; readonly frame?: number };
          const preexistingStage = target._tag === "Png" ? "capture" : "encoding";
          if (existsSync(ctx.outPath)) {
            return yield* new RenderJobFailed({ stage: preexistingStage, summary: `output exists: ${ctx.outPath}` });
          }
          yield* verifyManifest(ctx.manifestPath).pipe(
            Effect.mapError((error) => toJobFailed(error, "manifest")),
          );
          if (target._tag === "Png") {
            return yield* host
              .renderStill({ manifestPath: ctx.manifestPath, frame: target.frame ?? 0, outPath: ctx.outPath })
              .pipe(
                Effect.mapError((error) =>
                  toJobFailed(error, error._tag === "ManifestInvalid" ? "manifest" : "capture"),
                ),
                Effect.map((path) => ({ path })),
              );
          }
          return yield* host
            .exportMp4({ manifestPath: ctx.manifestPath, outPath: ctx.outPath })
            .pipe(
              Effect.mapError((error) =>
                toJobFailed(
                  error,
                  error._tag === "ManifestInvalid"
                    ? "manifest"
                    : error._tag === "EncodingFailed"
                      ? "encoding"
                      : "capture",
                ),
              ),
              Effect.map((path) => ({ path })),
            );
        }),
    };
  }),
);
