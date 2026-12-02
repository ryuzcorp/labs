/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import * as Schema from "effect/Schema"
import { Marker } from "areia"
import { Timeline } from "areia/dom"
import mark from "./assets/mark.svg"
import "./release.css"

export const ReleaseMarker = Marker.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

const styles = stylex.create({
  stage: {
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

export const Release = Timeline.define({
  name: "Release",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 120,
  params: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  state: Schema.Struct({ label: Schema.Boolean, pulse: Schema.Number }),
  markers: ReleaseMarker,
  keyframes: { entrance: [{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "easeOut" }] },
}).make({
  init: () => ({ label: false, pulse: 0 }),
  markers: () => [Marker.at(24, ReleaseMarker.LabelShown())],
  rules: [Marker.after(ReleaseMarker.LabelShown, 12, () => ReleaseMarker.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ keyframes }) => ({ opacity: keyframes.entrance, offsetY: (1 - keyframes.entrance) * 32 }),
  view: ({ params, state, derived }) => (
    <section {...stylex.attrs(styles.stage)}>
      <img {...stylex.attrs(styles.mark)} src={mark} alt="" width={64} height={64} />
      <h1
        {...stylex.attrs(
          styles.title,
          styles.motion(derived.opacity, "translateY(" + derived.offsetY + "px)"),
        )}
      >
        {params.headline}
      </h1>
      <p {...stylex.attrs(styles.label)}>{state.label ? params.product : "\u00a0"}</p>
    </section>
  ),
})
export default Release
