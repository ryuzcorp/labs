import { Schema } from "effect"

export class FrameOutOfRange extends Schema.TaggedError<FrameOutOfRange>()("FrameOutOfRange", {
  frame: Schema.Number,
  duration: Schema.Number,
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

export class SceneInvalid extends Schema.TaggedError<SceneInvalid>()("SceneInvalid", {
  message: Schema.String,
}) {}

export class TrackInvalid extends Schema.TaggedError<TrackInvalid>()("TrackInvalid", {
  message: Schema.String,
}) {}

export class CueOutOfRange extends Schema.TaggedError<CueOutOfRange>()("CueOutOfRange", {
  message: Schema.String,
  frame: Schema.Number,
}) {}
