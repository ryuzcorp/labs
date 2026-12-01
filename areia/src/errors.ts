import { Schema } from "effect"

export class FrameOutOfRange extends Schema.TaggedError<FrameOutOfRange>()("FrameOutOfRange", {
  frame: Schema.Number,
  durationInFrames: Schema.Number,
}) {}

export class PropsInvalid extends Schema.TaggedError<PropsInvalid>()("PropsInvalid", {
  message: Schema.String,
}) {}

export class PreparationFailed extends Schema.TaggedError<PreparationFailed>()("PreparationFailed", {
  message: Schema.String,
}) {}

export class InputInvalid extends Schema.TaggedError<InputInvalid>()("InputInvalid", {
  message: Schema.String,
}) {}

export class CompositionInvalid extends Schema.TaggedError<CompositionInvalid>()("CompositionInvalid", {
  message: Schema.String,
}) {}

export class TrackInvalid extends Schema.TaggedError<TrackInvalid>()("TrackInvalid", {
  message: Schema.String,
}) {}
