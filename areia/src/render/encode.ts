import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Context, Effect, Layer } from "effect";
import { EncodingFailed } from "./errors.ts";
import { trackEncode } from "./interrupt.ts";
export interface EncodeMp4Input {
  readonly framesDir: string;
  readonly frameRate: number;
  readonly frameCount: number;
  readonly outPath: string;
}

export class Encoder extends Context.Service<Encoder, {
  readonly encodeMp4: (input: EncodeMp4Input) => Effect.Effect<string, EncodingFailed>;
}>()("areia/Encoder") {}

function removePartial(partial: string): void {
  try {
    rmSync(partial, { force: true });
  } catch {
    // ignore cleanup failures
  }
}

function spawnFfmpeg(args: readonly string[]): ChildProcess {
  return spawn("ffmpeg", [...args], { stdio: ["ignore", "ignore", "pipe"] });
}

/**
 * Encode `frame-%04d.png` frames to H.264 mp4. Writes to `<outPath>.partial`
 * and renames to `outPath` only after FFmpeg exits 0. Interrupt kills FFmpeg
 * and deletes the partial.
 */
function runEncode(input: EncodeMp4Input): Effect.Effect<string, EncodingFailed> {
  return Effect.gen(function* () {
    if (existsSync(input.outPath)) {
      return yield* new EncodingFailed({ message: `output exists: ${input.outPath}` });
    }
    yield* Effect.tryPromise({
      try: () => mkdir(dirname(input.outPath), { recursive: true }),
      catch: (error) => new EncodingFailed({
        message: `cannot create output directory: ${error instanceof Error ? error.message : String(error)}`,
      }),
    });
    const partial = `${input.outPath}.partial`;
    yield* Effect.promise(() => rm(partial, { force: true }));
    const args = [
      "-y",
      "-framerate",
      String(input.frameRate),
      "-start_number",
      "0",
      "-i",
      join(input.framesDir, "frame-%04d.png"),
      "-frames:v",
      String(input.frameCount),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-f",
      "mp4",
      partial,
    ];
    return yield* Effect.callback<string, EncodingFailed>((resume) => {
      let child: ChildProcess;
      let untrackEncode: () => void = () => undefined;
      const stderr: Buffer[] = [];
      try {
        child = spawnFfmpeg(args);
        untrackEncode = trackEncode(child, partial);
        child.stderr?.on("data", (chunk: Buffer) => {
          stderr.push(chunk);
        });
      } catch (error) {
        removePartial(partial);
        resume(
          Effect.fail(
            new EncodingFailed({
              message: `ffmpeg spawn failed: ${error instanceof Error ? error.message : String(error)}`,
            }),
          ),
        );
        return;
      }
      child.on("error", (error: Error) => {
        removePartial(partial);
        untrackEncode();
        resume(Effect.fail(new EncodingFailed({ message: `ffmpeg spawn failed: ${error.message}` })));
      });
      child.on("close", (code: number | null) => {
        void (async () => {
          if (code === 0) {
            try {
              await rename(partial, input.outPath);
            } catch (error) {
              removePartial(partial);
              untrackEncode();
              resume(
                Effect.fail(
                  new EncodingFailed({
                    message: `ffmpeg output rename failed: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                  }),
                ),
              );
              return;
            }
            untrackEncode();
            resume(Effect.succeed(input.outPath));
          } else {
            removePartial(partial);
            untrackEncode();
            const detail = Buffer.concat(stderr).toString("utf8").trim().split("\n").slice(-6).join(" ");
            resume(Effect.fail(new EncodingFailed({ message: `ffmpeg exited with code ${String(code)}: ${detail}` })));
          }
        })();
      });
      return Effect.sync(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already exited
        }
        removePartial(partial);
        untrackEncode();
      });
    });
  });
}

export const EncoderLive = Layer.succeed(Encoder, {
  encodeMp4: (input: EncodeMp4Input) => runEncode(input),
});
