/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex"
import * as Schema from "effect/Schema"
import { Cue, Simulation, Track } from "areia"
import { Scene } from "areia/dom"

export const IntroCue = Cue.TaggedEnum({
  TitleShown: {},
})

const Spark = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  vx: Schema.Number,
  vy: Schema.Number,
  r: Schema.Number,
  alpha: Schema.Number,
})
const Sparks = Schema.Array(Spark)

const SPARK_COUNT = 36

const styles = stylex.create({
  scene: {
    position: "absolute",
    inset: 0,
    display: "grid",
    placeContent: "center",
    textAlign: "center",
    backgroundColor: "#0b0b12",
    color: "#f8fafc",
    fontFamily: "sans-serif",
    overflow: "hidden",
  },
  sky: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
  },
  title: {
    fontSize: 110,
    margin: 0,
    lineHeight: 1.05,
    zIndex: 1,
  },
  fade: (opacity: number) => ({ opacity }),
})

export const Intro = Scene.define({
  name: "Intro",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 60,
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ title: Schema.Boolean }),
  cue: IntroCue,
  tracks: { fade: Track.keyframes([{ frame: 12, value: 0 }, { frame: 24, value: 1, ease: "outCubic" }]) },
}).make({
  init: () => ({ title: false }),
  script: () => [Cue.at(12, IntroCue.TitleShown())],
  evolve: {
    TitleShown: ($) => $.evolve({ title: true }),
  },
  derive: ({ tracks }) => ({ opacity: tracks.fade }),
  simulations: {
    sparks: Simulation.make({
      state: Sparks,
      seed: "intro-sparks",
      init: () =>
        Array.from({ length: SPARK_COUNT }, (_, i) => ({
          x: (i * 173 + 97) % 1920,
          y: (i * 311 + 53) % 1080,
          vx: ((i * 37) % 5) - 2,
          vy: -1 - ((i * 53) % 3),
          r: 2 + ((i * 29) % 4),
          alpha: 0.25 + (((i * 41) % 50) / 100),
        })),
      step: (state, { rng }) =>
        state.map((spark) => {
          const x = spark.x + spark.vx + rng.range(-0.4, 0.4)
          const y = spark.y + spark.vy + rng.range(-0.4, 0.2)
          const alpha = spark.alpha - 0.004
          if (alpha <= 0 || y < -10) {
            return {
              x: rng.range(0, 1920),
              y: 1090,
              vx: rng.range(-2, 2),
              vy: rng.range(-4, -1),
              r: 2 + rng.int(0, 4),
              alpha: rng.range(0.25, 0.75),
            }
          }
          return {
            x: x < -10 ? 1930 : x > 1930 ? -10 : x,
            y,
            vx: spark.vx,
            vy: spark.vy,
            r: spark.r,
            alpha,
          }
        }),
      checkpointEvery: 30,
    }),
  },
  view: ({ props, model, derived, simulations }) => (
    <section {...stylex.attrs(styles.scene)}>
      <svg {...stylex.attrs(styles.sky)} viewBox="0 0 1920 1080">
        {simulations.sparks.map((spark, i) => (
          <circle
            key={i}
            cx={spark.x}
            cy={spark.y}
            r={spark.r}
            fill="#a5b4fc"
            opacity={Math.max(0, Math.min(1, spark.alpha))}
          />
        ))}
      </svg>
      <h1 {...stylex.attrs(styles.title, styles.fade(derived.opacity))}>
        {model.title ? props.title : "\u00a0"}
      </h1>
    </section>
  ),
})
export default Intro
