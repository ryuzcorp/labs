/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import * as Schema from "effect/Schema"
import { Cue, Track } from "areia"
import { Scene } from "areia/dom"
import mark from "./assets/mark.svg"
import "./release.css"

export const ReleaseCue = Cue.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

const styles = stylex.create({
  scene: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeContent: "center",
    textAlign: "center",
    backgroundColor: "#111827",
    color: "#f8fafc",
    fontFamily: "Areia Demo, sans-serif",
  },
  mark: {
    width: 64,
    height: 64,
    justifySelf: "center",
  },
  title: {
    fontSize: 96,
    margin: 0,
    lineHeight: 1.05,
  },
  label: {
    fontSize: 28,
    color: "#a5b4fc",
  },
  motion: (opacity: number, transform: string) => ({ opacity, transform }),
})

export const Release = Scene.define({
  name: "Release",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 120,
  props: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  model: Schema.Struct({ label: Schema.Boolean, pulse: Schema.Number }),
  cue: ReleaseCue,
  tracks: { entrance: Track.keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "outCubic" }]) },
}).make({
  init: () => ({ label: false, pulse: 0 }),
  script: () => [Cue.at(24, ReleaseCue.LabelShown())],
  rules: [Cue.after(ReleaseCue.LabelShown, 12, () => ReleaseCue.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ tracks }) => ({ opacity: tracks.entrance, offsetY: (1 - tracks.entrance) * 32 }),
  view: ({ props, model, derived }) => (
    <section {...stylex.attrs(styles.scene)}>
      <img {...stylex.attrs(styles.mark)} src={mark} alt="" width={64} height={64} />
      <h1
        {...stylex.attrs(
          styles.title,
          styles.motion(derived.opacity, "translateY(" + derived.offsetY + "px)"),
        )}
      >
        {props.headline}
      </h1>
      <p {...stylex.attrs(styles.label)}>{model.label ? props.product : "\u00a0"}</p>
    </section>
  ),
})
export default Release
