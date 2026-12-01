import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderId } from "./id.ts";
import { NotRunning, StaleAttempt } from "./CompleteRender.command.ts";

export class RenderFailed extends Domain.Event("RenderFailed", {
  stage: Schema.String,
  summary: Schema.String,
}) {}

export class FailRender extends Domain.Command("FailRender", {
  target: RenderId,
  input: { attemptId: Schema.String, stage: Schema.String, summary: Schema.String },
  events: [RenderFailed],
  rejects: [NotRunning, StaleAttempt],
}) {}
