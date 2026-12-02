/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import * as Schema from "effect/Schema"
import { Cue, Track } from "areia"
import { Scene } from "areia/dom"
import { Intro } from "./intro.scene.tsx"
import { Release } from "../release/release.scene.tsx"

export const LaunchCue = Cue.TaggedEnum({})

const styles = stylex.create({
  scene: {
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

export const Launch = Scene.define({
  name: "Launch",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 165,
  props: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  model: Schema.Struct({}),
  cue: LaunchCue,
  tracks: { crossfade: Track.keyframes([{ frame: 45, value: 0 }, { frame: 60, value: 1 }]) },
}).make({
  init: () => ({}),
  derive: ({ tracks }) => ({ mix: tracks.crossfade }),
  view: ({ props, derived }) => (
    <section {...stylex.attrs(styles.scene)}>
      <div {...stylex.attrs(styles.layer(1 - derived.mix))}>
        <Intro from={0} duration={60} props={{ title: props.product }} />
      </div>
      <div {...stylex.attrs(styles.layer(derived.mix))}>
        <Release from={45} props={props} />
      </div>
    </section>
  ),
})
export default Launch
