import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderId } from "./id.ts";

export class RenderCompleted extends Domain.Event("RenderCompleted", {
  artifact: Schema.String,
}) {}

export class NotRunning extends Domain.Rejection("NotRunning") {}

export class StaleAttempt extends Domain.Rejection("StaleAttempt") {}

export class CompleteRender extends Domain.Command("CompleteRender", {
  target: RenderId,
  input: { attemptId: Schema.String, artifact: Schema.String },
  events: [RenderCompleted],
  rejects: [NotRunning, StaleAttempt],
}) {}
