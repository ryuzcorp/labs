/** @jsxImportSource areia/dom */
import * as Schema from "effect/Schema"
import { Cue, Prepare, Simulation, Track } from "areia"
import { Scene } from "areia/dom"
export const ReleaseCue = Cue.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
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
  rules: [Cue.after(ReleaseCue.LabelShown, 12, (_trigger) => ReleaseCue.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ tracks }) => ({ opacity: tracks.entrance, offsetY: (1 - tracks.entrance) * 32 }),
  simulations: {
    sparks: Simulation.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "sparks",
      init: () => ({ x: 0 }),
      step: (state, { rng, model, props }) => ({ x: state.x + rng.next() + model.pulse + props.product.length }),
    }),
    embers: {
      state: Schema.Struct({ y: Schema.Number }),
      seed: "embers",
      init: () => ({ y: 1 }),
      step: (state: { y: number }, { model }) => ({ y: state.y + model.pulse }),
    },
  },
  view: ({ props, model, derived }) => (
    <section>
      <h1>{props.product}</h1>
      <p>{props.headline}</p>
      <p>{model.label ? derived.opacity : derived.offsetY}</p>
    </section>
  ),
})

const goodProps = { product: "Areia", headline: "Ships today" }

export const directCall = Release({ from: 45, props: goodProps })
export const directCallDuration = Release({ from: 0, duration: 60, props: goodProps })
export const jsxChild = <Release from={45} props={goodProps} />
export const jsxChildKeyed = <Release from={0} duration={60} props={goodProps} key="intro" />

class ProbeLookup extends Prepare.Service<ProbeLookup>()("scenetypes/Probe", {
  args: { id: Schema.String },
  success: Schema.Struct({ name: Schema.String }),
}) {}

export const Prepared = Scene.define({
  name: "Prepared",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({}),
  cue: ReleaseCue,
  tracks: {},
  prepares: { item: { service: ProbeLookup, args: ({ props }) => ({ id: props.id }) } },
}).make({
  init: () => ({}),
  view: () => null,
})

// @ts-expect-error - a scene with prepares used as a JSX child must fail
export const badPreparedChild = <Prepared from={0} props={{ id: "x" }} />

// @ts-expect-error - calling a scene with prepares must fail
export const badPreparedCall = Prepared({ from: 0, props: { id: "x" } })
export const Child = Scene.define({
  name: "Child",
  size: { width: 640, height: 480 },
  fps: 30,
  duration: 60,
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ count: Schema.Number }),
  cue: ReleaseCue,
  tracks: {},
}).make({
  init: () => ({ count: 0 }),
  view: () => null,
})

// @ts-expect-error - wrong child props type must fail
export const badChildProps = Child({ from: 0, props: { title: 42 } })

export const misspelledEvolve = Scene.define({
  name: "MisspelledEvolve",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({}),
  model: Schema.Struct({ label: Schema.Boolean }),
  cue: ReleaseCue,
  tracks: {},
}).make({
  init: () => ({ label: false }),
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    // @ts-expect-error - unknown cue tag in evolve must fail
    Nope: ($) => $.evolve({ label: true }),
  },
  view: () => null,
})

export const badPatch = Scene.define({
  name: "BadPatch",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({}),
  model: Schema.Struct({ label: Schema.Boolean }),
  cue: ReleaseCue,
  tracks: {},
}).make({
  init: () => ({ label: false }),
  evolve: {
    // @ts-expect-error - $.evolve with a number for a boolean field must fail
    LabelShown: ($) => $.evolve({ label: 1 }),
  },
  view: () => null,
})

export const badCuePayload = Scene.define({
  name: "BadCuePayload",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({}),
  model: Schema.Struct({ pulse: Schema.Number }),
  cue: ReleaseCue,
  tracks: {},
}).make({
  init: () => ({ pulse: 0 }),
  evolve: {
    // @ts-expect-error - unknown cue payload field must fail
    Pulsed: ($, cue) => $.evolve({ pulse: cue.nope }),
  },
  view: () => null,
})

export const badTracks = Scene.define({
  name: "BadTracks",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  cue: ReleaseCue,
  tracks: { entrance: Track.keyframes([{ frame: 0, value: 0 }]) },
}).make({
  init: () => ({}),
  // @ts-expect-error - misspelled track name must fail
  derive: ({ tracks }) => ({ opacity: tracks.entrace }),
  view: () => null,
})

export const badAfterTag = Cue.after(
  // @ts-expect-error - misspelled cue tag in Cue.after must fail
  ReleaseCue.LabelTypo,
  12,
  () => ReleaseCue.LabelShown(),
)

export const badAfterTrigger = Cue.after(ReleaseCue.LabelShown, 12, (trigger) =>
  // @ts-expect-error - unknown trigger payload field must fail
  ReleaseCue.Pulsed({ strength: trigger.nope }),
)

export const badSimModel = Scene.define({
  name: "BadSimModel",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({}),
  model: Schema.Struct({ pulse: Schema.Number }),
  cue: ReleaseCue,
  tracks: {},
}).make({
  init: () => ({ pulse: 0 }),
  simulations: {
    sparks: Simulation.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "sparks",
      init: () => ({ x: 0 }),
      // @ts-expect-error - unknown model field in step must fail
      step: (state, { model }) => ({ x: state.x + model.nope }),
    }),
  },
  view: () => null,
})
