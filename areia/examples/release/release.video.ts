import * as Schema from "effect/Schema"
import { Composition, Timeline, Track } from "areia"

export default Composition.make("release", {
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 120,
  props: Schema.Struct({
    product: Schema.String,
    headline: Schema.String,
  }),
  tracks: {
    entrance: Track.keyframes([
      { frame: 0, value: 0 },
      { frame: 18, value: 1, ease: "outCubic" },
    ]),
  },
  sample: ({ frame, input, tracks }) => ({
    ...input,
    opacity: tracks.entrance,
    offsetY: (1 - tracks.entrance) * 32,
    showLabel: Timeline.sequence({ from: 24, duration: 96 }, frame) !== undefined,
  }),
})
