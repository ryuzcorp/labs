/** @jsxImportSource areia/dom */
import { Composition, Track } from "areia"
import { defineDomView } from "areia/dom"
import * as Schema from "effect/Schema"

const C = Composition.make("t", {
  width: 2, height: 2, fps: 1, durationInFrames: 2,
  props: Schema.Struct({ headline: Schema.String }),
  tracks: { entrance: Track.keyframes([{ frame: 0, value: 0 }]) },
  sample: ({ input, tracks }) => ({ headline: input.headline, opacity: tracks.entrance }),
})

defineDomView(C, (frame) => {
  void frame.headline
  void frame.opacity
  // @ts-expect-error
  return <div>{frame.nope}</div>
})
