import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderId } from "./id.ts";

export class RenderStarted extends Domain.Event("RenderStarted", {
  attemptId: Schema.String,
}) {}

export class NotQueued extends Domain.Rejection("NotQueued") {}

export class StartRender extends Domain.Command("StartRender", {
  target: RenderId,
  input: { attemptId: Schema.String },
  events: [RenderStarted],
  rejects: [NotQueued],
}) {}
