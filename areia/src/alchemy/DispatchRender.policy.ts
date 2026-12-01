import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { randomUUID } from "node:crypto";
import * as Domain from "@alchemy.run/domain";
import { toRenderId } from "./id.ts";
import { RenderQueued } from "./QueueRender.command.ts";
import { StartRender } from "./StartRender.command.ts";
import { CompleteRender } from "./CompleteRender.command.ts";
import { FailRender } from "./FailRender.command.ts";
import { RenderJob } from "./RenderJob.aggregate.ts";

export class RenderJobFailed extends Schema.TaggedError<RenderJobFailed>()("RenderJobFailed", {
  stage: Schema.String,
  summary: Schema.String,
}) {}

export interface RenderRequest {
  readonly renderId: string;
  readonly manifestId: string;
  readonly target: { readonly _tag: "Mp4" } | { readonly _tag: "Png"; readonly frame: number };
  readonly attemptId: string;
}

export interface ArtifactRef {
  readonly path: string;
}

export class RenderExecutor extends Context.Service<RenderExecutor, {
  readonly execute: (request: RenderRequest) => Effect.Effect<ArtifactRef, RenderJobFailed>;
}>()("areia/RenderExecutor") {}

export class DispatchRender extends Domain.Policy("DispatchRender", {
  from: RenderJob,
  on: [RenderQueued],
}) {}

type DispatchTrigger = Domain.Policy.Trigger<typeof RenderJob, InstanceType<typeof RenderQueued>>;

const seen = new Set<string>();

export const DispatchRenderLive = DispatchRender.toLayer(
  Effect.gen(function* () {
    const jobs = yield* RenderJob;
    const executor = yield* RenderExecutor;
    return Effect.fn(function* (trigger: DispatchTrigger) {
      const { source, event } = trigger;
      const id = String(source.id);
      if (seen.has(id)) return;
      seen.add(id);
      const target = toRenderId(id);
      const attemptId = randomUUID();
      const started = yield* Effect.exit(
        jobs.send(target, new StartRender({ attemptId }), { commandId: `start:${id}` }),
      );
      if (started._tag === "Failure") return;
      const exit = yield* Effect.exit(executor.execute({
        renderId: id,
        manifestId: event.manifestId,
        target: event.target,
        attemptId,
      }));
      if (exit._tag === "Success") {
        yield* jobs.send(
          target,
          new CompleteRender({ attemptId, artifact: exit.value.path }),
          { commandId: `complete:${id}:${attemptId}` },
        ).pipe(Effect.ignore);
      } else {
        const failure = Cause.findErrorOption(exit.cause);
        const error = Option.isSome(failure) ? failure.value : undefined;
        const failed = error instanceof RenderJobFailed
          ? error
          : new RenderJobFailed({ stage: "capture", summary: "executor failed" });
        yield* jobs.send(
          target,
          new FailRender({ attemptId, stage: failed.stage, summary: failed.summary }),
          { commandId: `fail:${id}:${attemptId}` },
        ).pipe(Effect.ignore);
      }
    });
  }),
);
