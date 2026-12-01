import * as Schema from "effect/Schema";

export const RenderId = Schema.String.pipe(Schema.brand("RenderId"));
export type RenderId = typeof RenderId.Type;

export const toRenderId = (id: string): RenderId => id as RenderId;

export const RenderTarget = Schema.Union([
  Schema.TaggedStruct("Mp4", {}),
  Schema.TaggedStruct("Png", { frame: Schema.Number }),
]);

export type RenderTarget = typeof RenderTarget.Type;
