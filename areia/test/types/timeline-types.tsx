/** @jsxImportSource areia/dom */
import * as Schema from "effect/Schema"
import { Generator, Marker, Prepare } from "areia"
import { Timeline } from "areia/dom"
export const ReleaseMarker = Marker.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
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
  rules: [Marker.after(ReleaseMarker.LabelShown, 12, (_trigger) => ReleaseMarker.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ keyframes }) => ({ opacity: keyframes.entrance, offsetY: (1 - keyframes.entrance) * 32 }),
  generators: {
    sparks: Generator.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "sparks",
      init: () => ({ x: 0 }),
      step: (state, { rng, state: timelineState, params }) => ({
        x: state.x + rng.next() + timelineState.pulse + params.product.length,
      }),
    }),
    embers: {
      state: Schema.Struct({ y: Schema.Number }),
      seed: "embers",
      init: () => ({ y: 1 }),
      step: (state: { y: number }, { state: timelineState }) => ({ y: state.y + timelineState.pulse }),
    },
  },
  view: ({ params, state, derived }) => (
    <section>
      <h1>{params.product}</h1>
      <p>{params.headline}</p>
      <p>{state.label ? derived.opacity : derived.offsetY}</p>
    </section>
  ),
})

const goodParams = { product: "Areia", headline: "Ships today" }

export const directCall = Release({ start: 45, params: goodParams })
export const directCallDuration = Release({ start: 0, duration: 60, params: goodParams })
export const jsxChild = <Release start={45} params={goodParams} />
export const jsxChildKeyed = <Release start={0} duration={60} params={goodParams} key="intro" />

class ProbeLookup extends Prepare.Service<ProbeLookup>()("timelinetypes/Probe", {
  args: { id: Schema.String },
  success: Schema.Struct({ name: Schema.String }),
}) {}

export const Prepared = Timeline.define({
  name: "Prepared",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({ id: Schema.String }),
  state: Schema.Struct({}),
  markers: ReleaseMarker,
  prepares: { item: { service: ProbeLookup, args: ({ params }) => ({ id: params.id }) } },
}).make({
  init: () => ({}),
  view: () => null,
})

// @ts-expect-error - a timeline with prepares used as a JSX child must fail
export const badPreparedChild = <Prepared start={0} params={{ id: "x" }} />

// @ts-expect-error - calling a timeline with prepares must fail
export const badPreparedCall = Prepared({ start: 0, params: { id: "x" } })
export const Child = Timeline.define({
  name: "Child",
  resolution: { width: 640, height: 480 },
  frameRate: 30,
  duration: 60,
  params: Schema.Struct({ title: Schema.String }),
  state: Schema.Struct({ count: Schema.Number }),
  markers: ReleaseMarker,
}).make({
  init: () => ({ count: 0 }),
  view: () => null,
})

// @ts-expect-error - wrong child params type must fail
export const badChildParams = Child({ start: 0, params: { title: 42 } })

export const misspelledEvolve = Timeline.define({
  name: "MisspelledEvolve",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({ label: Schema.Boolean }),
  markers: ReleaseMarker,
}).make({
  init: () => ({ label: false }),
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    // @ts-expect-error - unknown marker tag in evolve must fail
    Nope: ($) => $.evolve({ label: true }),
  },
  view: () => null,
})

export const badPatch = Timeline.define({
  name: "BadPatch",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({ label: Schema.Boolean }),
  markers: ReleaseMarker,
}).make({
  init: () => ({ label: false }),
  evolve: {
    // @ts-expect-error - $.evolve with a number for a boolean field must fail
    LabelShown: ($) => $.evolve({ label: 1 }),
  },
  view: () => null,
})

export const badMarkerPayload = Timeline.define({
  name: "BadMarkerPayload",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({ pulse: Schema.Number }),
  markers: ReleaseMarker,
}).make({
  init: () => ({ pulse: 0 }),
  evolve: {
    // @ts-expect-error - unknown marker payload field must fail
    Pulsed: ($, marker) => $.evolve({ pulse: marker.nope }),
  },
  view: () => null,
})

export const badKeyframes = Timeline.define({
  name: "BadKeyframes",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({}),
  markers: ReleaseMarker,
  keyframes: { entrance: [{ frame: 0, value: 0 }] },
}).make({
  init: () => ({}),
  // @ts-expect-error - misspelled keyframe name must fail
  derive: ({ keyframes }) => ({ opacity: keyframes.entrace }),
  view: () => null,
})

export const badEase = Timeline.define({
  name: "BadEase",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({}),
  markers: ReleaseMarker,
  keyframes: {
    // @ts-expect-error - ease other than "linear" or "easeOut" must fail
    entrance: [{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "smooth" }],
  },
}).make({
  init: () => ({}),
  view: () => null,
})

export const badAfterTag = Marker.after(
  // @ts-expect-error - misspelled marker tag in Marker.after must fail
  ReleaseMarker.LabelTypo,
  12,
  () => ReleaseMarker.LabelShown(),
)

export const badAfterTrigger = Marker.after(ReleaseMarker.LabelShown, 12, (trigger) =>
  // @ts-expect-error - unknown trigger payload field must fail
  ReleaseMarker.Pulsed({ strength: trigger.nope }),
)

export const badGeneratorState = Timeline.define({
  name: "BadGeneratorState",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({}),
  state: Schema.Struct({ pulse: Schema.Number }),
  markers: ReleaseMarker,
}).make({
  init: () => ({ pulse: 0 }),
  generators: {
    sparks: Generator.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "sparks",
      init: () => ({ x: 0 }),
      // @ts-expect-error - unknown state field in step must fail
      step: (gen, { state: timelineState }) => ({ x: gen.x + timelineState.nope }),
    }),
  },
  view: () => null,
})
