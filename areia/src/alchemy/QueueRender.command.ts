import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderId, RenderTarget } from "./id.ts";

export class RenderQueued extends Domain.Event("RenderQueued", {
  manifestId: Schema.String,
  target: RenderTarget,
}) {}

export class NotNew extends Domain.Rejection("NotNew") {}

export class QueueRender extends Domain.Command("QueueRender", {
  target: RenderId,
  input: { manifestId: Schema.String, target: RenderTarget },
  events: [RenderQueued],
  rejects: [NotNew],
}) {}
