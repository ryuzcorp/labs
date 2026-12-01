import { Schema } from "effect"
import { Composition } from "../../src/index.ts"
import { Track } from "../../src/index.ts"

export const typed = Composition.make("typed", {
  width: 640,
  height: 480,
  fps: 30,
  durationInFrames: 60,
  props: Schema.Struct({ product: Schema.String }),
  tracks: { entrance: Track.keyframes([{ frame: 0, value: 0 }, { frame: 10, value: 1 }]) },
  sample: ({ input, tracks }) => {
    const good: number = tracks.entrance
    const name: string = input.product
    // @ts-expect-error - misspelled track name must fail typecheck
    const bad: number = tracks.entrace
    return good + name.length + bad
  },
})
