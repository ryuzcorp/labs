import { Schema } from "effect"

export class ExportAborted extends Schema.TaggedError<ExportAborted>()("ExportAborted", {
  message: Schema.String,
}) {}

export class ExportUnsupported extends Schema.TaggedError<ExportUnsupported>()("ExportUnsupported", {
  message: Schema.String,
}) {}

export class RenderFailed extends Schema.TaggedError<RenderFailed>()("RenderFailed", {
  message: Schema.String,
  frame: Schema.Number,
}) {}
