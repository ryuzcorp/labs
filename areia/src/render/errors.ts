import * as Schema from "effect/Schema";

export class BuildFailed extends Schema.TaggedError<BuildFailed>()("BuildFailed", {
  message: Schema.String,
}) {}

export class ManifestInvalid extends Schema.TaggedError<ManifestInvalid>()("ManifestInvalid", {
  message: Schema.String,
}) {}

export class CaptureFailed extends Schema.TaggedError<CaptureFailed>()("CaptureFailed", {
  message: Schema.String,
}) {}

export class EncodingFailed extends Schema.TaggedError<EncodingFailed>()("EncodingFailed", {
  message: Schema.String,
}) {}
