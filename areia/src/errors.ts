import { Schema } from "effect"

export class FrameOutOfRange extends Schema.TaggedError<FrameOutOfRange>()("FrameOutOfRange", {
  frame: Schema.Number,
  duration: Schema.Number,
}) {}

export class ParamsInvalid extends Schema.TaggedError<ParamsInvalid>()("ParamsInvalid", {
  message: Schema.String,
}) {}

export class PreparationFailed extends Schema.TaggedError<PreparationFailed>()("PreparationFailed", {
  message: Schema.String,
}) {}

export class InputInvalid extends Schema.TaggedError<InputInvalid>()("InputInvalid", {
  message: Schema.String,
}) {}

export class TimelineInvalid extends Schema.TaggedError<TimelineInvalid>()("TimelineInvalid", {
  message: Schema.String,
}) {}

export class KeyframesInvalid extends Schema.TaggedError<KeyframesInvalid>()("KeyframesInvalid", {
  message: Schema.String,
}) {}

export class MarkerOutOfRange extends Schema.TaggedError<MarkerOutOfRange>()("MarkerOutOfRange", {
  message: Schema.String,
  frame: Schema.Number,
}) {}
