import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderTarget } from "./id.ts";
import { RenderJob } from "./RenderJob.aggregate.ts";

export class RenderStatus extends Domain.View("RenderStatus", {
  from: [RenderJob],
  key: RenderJob,
  state: Schema.Struct({
    status: Schema.Literals(["new", "queued", "running", "completed", "failed"]),
    manifestId: Schema.optional(Schema.String),
    attemptId: Schema.optional(Schema.String),
    artifact: Schema.optional(Schema.String),
    stage: Schema.optional(Schema.String),
    summary: Schema.optional(Schema.String),
    target: Schema.optional(RenderTarget),
  }),
  initial: { status: "new" },
  evolve: {
    RenderQueued: (view, event) => ({
      ...view,
      status: "queued" as const,
      manifestId: event.manifestId,
      target: event.target,
    }),
    RenderStarted: (view, event) => ({
      ...view,
      status: "running" as const,
      attemptId: event.attemptId,
    }),
    RenderCompleted: (view, event) => ({
      ...view,
      status: "completed" as const,
      artifact: event.artifact,
    }),
    RenderFailed: (view, event) => ({
      ...view,
      status: "failed" as const,
      stage: event.stage,
      summary: event.summary,
    }),
  },
  version: 1,
}) {}
