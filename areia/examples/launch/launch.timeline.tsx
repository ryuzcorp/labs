/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import * as Schema from "effect/Schema"
import { Marker } from "areia"
import { Timeline } from "areia/dom"
import { Intro } from "./intro.timeline.tsx"
import { Release } from "../release/release.timeline.tsx"

export const LaunchMarker = Marker.TaggedEnum({})

const styles = stylex.create({
  stage: {
    position: "absolute",
    inset: 0,
    backgroundColor: "#0b0b12",
  },
  layer: (opacity: number) => ({
    position: "absolute",
    inset: 0,
    opacity,
  }),
})

export const Launch = Timeline.define({
  name: "Launch",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 165,
  params: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  state: Schema.Struct({}),
  markers: LaunchMarker,
  keyframes: { crossfade: [{ frame: 45, value: 0 }, { frame: 60, value: 1 }] },
}).make({
  init: () => ({}),
  derive: ({ keyframes }) => ({ mix: keyframes.crossfade }),
  view: ({ params, derived }) => (
    <section {...stylex.attrs(styles.stage)}>
      <div {...stylex.attrs(styles.layer(1 - derived.mix))}>
        <Intro start={0} duration={60} params={{ title: params.product }} />
      </div>
      <div {...stylex.attrs(styles.layer(derived.mix))}>
        <Release start={45} params={params} />
      </div>
    </section>
  ),
})
export default Launch
