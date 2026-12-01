import { createHash } from "node:crypto";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { toRenderId } from "./id.ts";
import { QueueRender } from "./QueueRender.command.ts";
import { RenderJob } from "./RenderJob.aggregate.ts";
import { RenderStatus } from "./RenderStatus.view.ts";
import { RenderJobFailed } from "./DispatchRender.policy.ts";
import type { ArtifactRef, RenderRequest } from "./DispatchRender.policy.ts";

export class RenderJobs extends Context.Service<RenderJobs, {
  readonly submit: (input: {
    readonly manifestId: string;
    readonly target: RenderRequest["target"];
  }) => Effect.Effect<{ readonly id: string }>;
  readonly awaitResult: (id: string) => Effect.Effect<ArtifactRef, RenderJobFailed>;
}>()("areia/RenderJobs") {}

export const RenderJobsLive = Layer.effect(
  RenderJobs,
  Effect.gen(function* () {
    const jobs = yield* RenderJob;
    const views = yield* RenderStatus;
    return {
      submit: (input: { readonly manifestId: string; readonly target: RenderRequest["target"] }) =>
        Effect.gen(function* () {
          const frame = input.target._tag === "Png" ? input.target.frame : "";
          const id = createHash("sha256")
            .update(`${input.manifestId}\n${input.target._tag}\n${frame}`)
            .digest("hex");
          yield* jobs.send(
            toRenderId(id),
            new QueueRender({ manifestId: input.manifestId, target: input.target }),
            { commandId: `queue:${id}` },
          ).pipe(Effect.catchTag("NotNew", () => Effect.void));
          return { id };
        }),
      awaitResult: (id: string) =>
        Effect.gen(function* () {
          const ref = RenderJob.ref(id);
          const deadline = Date.now() + 30 * 60 * 1000;
          let result: ArtifactRef | undefined = undefined;
          while (result === undefined) {
            const current = yield* views.get(ref).pipe(
              Effect.catchTag("ConsistencyTimeout", () => Effect.succeed(Option.none())),
            );
            if (Option.isSome(current)) {
              const status = current.value;
              if (status.status === "completed" && status.artifact !== undefined) {
                result = { path: status.artifact };
              } else if (status.status === "failed") {
                return yield* new RenderJobFailed({
                  stage: status.stage ?? "job",
                  summary: status.summary ?? "render failed",
                });
              }
            }
            if (result === undefined) {
              if (Date.now() >= deadline) {
                return yield* new RenderJobFailed({
                  stage: "job",
                  summary: "timed out waiting for render result",
                });
              }
              yield* Effect.sleep("20 millis");
            }
          }
          return result;
        }),
    };
  }),
);
