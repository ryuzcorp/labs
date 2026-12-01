import * as Domain from "@alchemy.run/domain";
import * as Layer from "effect/Layer";
import { RenderJob } from "./RenderJob.aggregate.ts";
import { RenderStatus } from "./RenderStatus.view.ts";
import { DispatchRender, DispatchRenderLive } from "./DispatchRender.policy.ts";
import type { RenderExecutor } from "./DispatchRender.policy.ts";
import { RenderJobs, RenderJobsLive } from "./RenderJobs.ts";

export class Areia extends Domain.Model("Areia", {
  aggregates: [RenderJob],
  views: [RenderStatus],
  policies: [DispatchRender],
}) {}

export const InMemory: Layer.Layer<RenderJobs, never, RenderExecutor> = RenderJobsLive.pipe(
  Layer.provide(Areia.layer(DispatchRenderLive)),
  Layer.provide(Domain.InMemory),
);
