import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { Cue, Simulation, Track, Video } from "../src/index.ts"
import { Prepare } from "../src/index.ts"
import { Scene } from "../src/dom/index.ts"
import { jsx } from "../src/dom/jsx-runtime.ts"
import {
  CueOutOfRange,
  FrameOutOfRange,
  InputInvalid,
  PropsInvalid,
  SceneInvalid,
} from "../src/errors.ts"

const ReleaseCue = Cue.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

const Release = Scene.define({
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
  simulations: {
    drift: Simulation.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "drift",
      init: () => ({ x: 0 }),
      step: (state, { rng }) => ({ x: state.x + rng.next() }),
      checkpointEvery: 7,
    }),
  },
  view: ({ props }) => jsx("section", { children: props.product }),
})

const props = { product: "Areia", headline: "Ships today" }
const prepareRelease = () => Effect.runPromise(Video.prepare(Release, props))

const failedWith = async <E>(effect: Effect.Effect<unknown, E>): Promise<E> => {
  try {
    await Effect.runPromise(effect)
  } catch (error) {
    return error as E
  }
  throw new Error("expected effect to fail")
}

const stateAt = async (frame: number) => {
  const snapshot = await prepareRelease()
  const state = Video.frameAt(snapshot, frame)
  if (state instanceof FrameOutOfRange) throw new Error(`frame ${frame} out of range`)
  return { snapshot, state }
}

describe("Video release scene", () => {
  test("frame 9 matches the derived spec values", async () => {
    const { state } = await stateAt(9)
    expect(state.frame).toBe(9)
    expect(state.time).toBe(9 / 30)
    expect(state.derived).toEqual({ opacity: 0.875, offsetY: 4 })
    expect(state.tracks["entrance"]).toBe(0.875)
    expect(state.cues).toEqual([])
  })

  test("label flips on at frame 24", async () => {
    const before = await stateAt(23)
    expect(before.state.model).toEqual({ label: false, pulse: 0 })
    const at = await stateAt(24)
    expect(at.state.model).toEqual({ label: true, pulse: 0 })
    expect(at.state.cues.map((cue) => cue._tag)).toEqual(["LabelShown"])
  })

  test("Pulsed rule fires at frame 36", async () => {
    const { state } = await stateAt(36)
    expect(state.model).toEqual({ label: true, pulse: 1 })
    expect(state.cues.map((cue) => cue._tag)).toEqual(["Pulsed"])
    const earlier = await stateAt(35)
    expect(earlier.state.model).toEqual({ label: true, pulse: 0 })
  })

  test("render returns the view node and empty children", async () => {
    const snapshot = await prepareRelease()
    const rendered = Video.render(snapshot, 9)
    if (rendered instanceof FrameOutOfRange) throw new Error("expected render success")
    expect(rendered.node).toEqual(jsx("section", { children: "Areia" }))
    expect(rendered.children).toEqual([])
    expect(rendered.state.hash).toBe(rendered.state.hash)
  })

  test("inspectAt reports tracks, timeline and children", async () => {
    const snapshot = await prepareRelease()
    const inspection = Video.inspectAt(snapshot, 9)
    if (inspection instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(inspection.trackDetails["entrance"]).toMatchObject({ value: 0.875, easing: "outCubic" })
    const fired = inspection.timeline.filter((entry) => entry.fired)
    expect(fired).toEqual([])
    const atLabel = Video.inspectAt(snapshot, 24)
    if (atLabel instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(atLabel.timeline.filter((entry) => entry.fired).map((entry) => entry.frame)).toEqual([24])
    expect(atLabel.children).toEqual([])
  })

  test("checksums cover every frame with stable hashes", async () => {
    const snapshot = await prepareRelease()
    const sums = Video.checksums(snapshot)
    expect(sums).toHaveLength(120)
    for (const sum of sums) {
      expect(sum).toMatch(/^[0-9a-f]{16}$/)
    }
    const again = await prepareRelease()
    expect(Video.checksums(again)).toEqual(sums)
  })

  test("seek order does not change hashes", async () => {
    const snapshot = await prepareRelease()
    const sequential = Video.checksums(snapshot)
    const order = [100, 3, 57, 0, 119, 24, 88, 36, 11, 60]
    const revisited = order.map((frame) => {
      const state = Video.frameAt(snapshot, frame)
      if (state instanceof FrameOutOfRange) throw new Error("unexpected range error")
      return state.hash
    })
    for (let i = 0; i < order.length; i++) {
      expect(revisited[i]).toBe(sequential[order[i]!])
    }
  })

  test("simulation state is deterministic and numeric", async () => {
    const first = await stateAt(15)
    const second = await stateAt(15)
    expect(second.state.simulations).toEqual(first.state.simulations)
    const walk = first.state.simulations["drift"]
    expect(typeof (walk as { x: unknown }).x).toBe("number")
  })

  test("hash is stable across key order", () => {
    expect(Video.hash({ a: 1, b: { c: 2, d: 3 } })).toBe(Video.hash({ b: { d: 3, c: 2 }, a: 1 }))
  })

  test("out-of-range frames return FrameOutOfRange", async () => {
    const snapshot = await prepareRelease()
    for (const frame of [-1, 1.5, 120, Number.NaN]) {
      const at = Video.frameAt(snapshot, frame)
      expect(at).toBeInstanceOf(FrameOutOfRange)
      expect((at as FrameOutOfRange).duration).toBe(120)
      expect(Video.render(snapshot, frame)).toBeInstanceOf(FrameOutOfRange)
      expect(Video.inspectAt(snapshot, frame)).toBeInstanceOf(FrameOutOfRange)
    }
  })

  test("invalid props fail with PropsInvalid", async () => {
    const error = await failedWith(Video.prepare(Release, { product: "Areia" }))
    expect(error).toBeInstanceOf(PropsInvalid)
  })

  test("script cue at duration fails with CueOutOfRange", async () => {
    const Bad = Scene.define({
      name: "Bad",
      size: { width: 2, height: 2 },
      fps: 1,
      duration: 4,
      props: Schema.Struct({}),
      model: Schema.Struct({}),
      cue: ReleaseCue,
      tracks: {},
    }).make({
      init: () => ({}),
      script: () => [Cue.at(4, ReleaseCue.LabelShown())],
      view: () => null,
    })
    const error = await failedWith(Video.prepare(Bad, {}))
    expect(error).toBeInstanceOf(CueOutOfRange)
    expect((error as CueOutOfRange).frame).toBe(4)
  })

  test("rule cues at or past the end are dropped", async () => {
    const Late = Scene.define({
      name: "Late",
      size: { width: 2, height: 2 },
      fps: 1,
      duration: 4,
      props: Schema.Struct({}),
      model: Schema.Struct({ pulse: Schema.Number }),
      cue: ReleaseCue,
      tracks: {},
    }).make({
      init: () => ({ pulse: 0 }),
      script: () => [Cue.at(1, ReleaseCue.LabelShown())],
      rules: [Cue.after(ReleaseCue.LabelShown, 200, () => ReleaseCue.Pulsed({ strength: 1 }))],
      evolve: { Pulsed: ($) => $.evolve({ pulse: 1 }) },
      view: () => null,
    })
    const snapshot = await Effect.runPromise(Video.prepare(Late, {}))
    expect(snapshot.timeline).toHaveLength(1)
    const end = Video.frameAt(snapshot, 3)
    if (end instanceof FrameOutOfRange) throw new Error("expected frame")
    expect(end.model).toEqual({ pulse: 0 })
  })

  test("rule delay 0 fails at make", () => {
    expect(() =>
      Scene.define({
        name: "Zero",
        size: { width: 2, height: 2 },
        fps: 1,
        duration: 4,
        props: Schema.Struct({}),
        model: Schema.Struct({}),
        cue: ReleaseCue,
        tracks: {},
      }).make({
        init: () => ({}),
        rules: [Cue.after(ReleaseCue.LabelShown, 0, () => ReleaseCue.LabelShown())],
        view: () => null,
      }),
    ).toThrow(SceneInvalid)
  })

  test("unknown evolve key fails at make", () => {
    const typoHandlers = {
      init: () => ({}),
      evolve: { Nope: () => ({}) },
      view: () => null,
    }
    expect(() =>
      Scene.define({
        name: "Typo",
        size: { width: 2, height: 2 },
        fps: 1,
        duration: 4,
        props: Schema.Struct({}),
        model: Schema.Struct({}),
        cue: ReleaseCue,
        tracks: {},
      }).make(typoHandlers as never),
    ).toThrow(SceneInvalid)
  })

  test("restore replays encoded props without services", async () => {
    const snapshot = await prepareRelease()
    const restored = await Effect.runPromise(Video.restore(Release, snapshot.encoded))
    expect(restored.props).toEqual(props)
    expect(Video.checksums(restored)).toEqual(Video.checksums(snapshot))
    const rendered = Video.render(restored, 9)
    if (rendered instanceof FrameOutOfRange) throw new Error("expected render")
    expect(rendered.node).toEqual(jsx("section", { children: "Areia" }))
  })

  test("restore rejects malformed input", async () => {
    const bad = await failedWith(Video.restore(Release, { nope: true }))
    expect(bad).toBeInstanceOf(InputInvalid)
  })
})

const ChildCue = Cue.TaggedEnum({ Tick: {} })

const Intro = Scene.define({
  name: "Intro",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 60,
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ ticks: Schema.Number }),
  cue: ChildCue,
  tracks: {},
}).make({
  init: () => ({ ticks: 0 }),
  script: () => [Cue.at(2, ChildCue.Tick())],
  evolve: { Tick: ($) => $.evolve({ ticks: $.model.ticks + 1 }) },
  view: ({ props, model }) => jsx("h2", { children: `${props.title}:${model.ticks}` }),
})

const ParentCue = Cue.TaggedEnum({ Go: {} })

const Parent = Scene.define({
  name: "Parent",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 120,
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Struct({ ready: Schema.Boolean }),
  cue: ParentCue,
  tracks: {},
}).make({
  init: () => ({ ready: true }),
  view: ({ props }) => Intro({ from: 45, duration: 10, props: { title: props.title } }),
})

const prepareParent = (title: string) => Effect.runPromise(Video.prepare(Parent, { title }))

class Lookup extends Prepare.Service<Lookup>()("video/Lookup", {
  args: { id: Schema.String },
  success: Schema.Struct({ name: Schema.String }),
}) {}

const PreparedChild = Scene.define({
  name: "PreparedChild",
  size: { width: 2, height: 2 },
  fps: 1,
  duration: 4,
  props: Schema.Struct({ id: Schema.String }),
  model: Schema.Struct({}),
  cue: ParentCue,
  tracks: {},
  prepares: { release: { service: Lookup, args: ({ props }) => ({ id: props.id }) } },
}).make({
  init: () => ({}),
  view: () => null,
})

describe("Video child scenes", () => {
  test("child is invisible outside its window", async () => {
    const snapshot = await prepareParent("Hi")
    const before = Video.render(snapshot, 44)
    if (before instanceof FrameOutOfRange) throw new Error("expected render")
    expect(before.node).toBeNull()
    expect(before.children).toEqual([])
    const after = Video.render(snapshot, 55)
    if (after instanceof FrameOutOfRange) throw new Error("expected render")
    expect(after.node).toBeNull()
    expect(after.children).toEqual([])
  })

  test("child renders inside its window with a trace", async () => {
    const snapshot = await prepareParent("Hi")
    const at = Video.render(snapshot, 45)
    if (at instanceof FrameOutOfRange) throw new Error("expected render")
    expect(at.node).toEqual(jsx("h2", { children: "Hi:0" }))
    expect(at.children).toHaveLength(1)
    expect(at.children[0]).toMatchObject({ name: "Intro", from: 45, localFrame: 0, cues: [], model: { ticks: 0 } })
    const tick = Video.render(snapshot, 47)
    if (tick instanceof FrameOutOfRange) throw new Error("expected render")
    expect(tick.node).toEqual(jsx("h2", { children: "Hi:1" }))
    expect(tick.children[0]).toMatchObject({ localFrame: 2, cues: ["Tick"], model: { ticks: 1 } })
    const edge = Video.render(snapshot, 54)
    if (edge instanceof FrameOutOfRange) throw new Error("expected render")
    expect(edge.children[0]).toMatchObject({ localFrame: 9 })
  })

  test("child trace appears in inspectAt", async () => {
    const snapshot = await prepareParent("Hi")
    const inspection = Video.inspectAt(snapshot, 47)
    if (inspection instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(inspection.children).toHaveLength(1)
    expect(inspection.children[0]).toMatchObject({ name: "Intro", cues: ["Tick"] })
  })

  test("child duration defaults to the child duration", async () => {
    const Wide = Scene.define({
      name: "Wide",
      size: { width: 2, height: 2 },
      fps: 1,
      duration: 8,
      props: Schema.Struct({}),
      model: Schema.Struct({}),
      cue: ParentCue,
      tracks: {},
    }).make({
      init: () => ({}),
      view: () => Intro({ from: 2, props: { title: "D" } }),
    })
    const snapshot = await Effect.runPromise(Video.prepare(Wide, {}))
    const at = Video.render(snapshot, 5)
    if (at instanceof FrameOutOfRange) throw new Error("expected render")
    expect(at.children[0]).toMatchObject({ name: "Intro", localFrame: 3 })
  })

  test("child with prepares throws SceneInvalid", async () => {
    const BadParent = Scene.define({
      name: "BadParent",
      size: { width: 2, height: 2 },
      fps: 1,
      duration: 4,
      props: Schema.Struct({}),
      model: Schema.Struct({}),
      cue: ParentCue,
      tracks: {},
    }).make({
      init: () => ({}),
      view: () => {
        Video.renderChild(PreparedChild, { from: 0, props: { id: "x" } })
        return null
      },
    })
    const snapshot = await Effect.runPromise(Video.prepare(BadParent, {}))
    expect(() => Video.render(snapshot, 0)).toThrow(SceneInvalid)
  })

  test("child with invalid props throws SceneInvalid", async () => {
    const BadProps = Scene.define({
      name: "BadProps",
      size: { width: 2, height: 2 },
      fps: 1,
      duration: 4,
      props: Schema.Struct({}),
      model: Schema.Struct({}),
      cue: ParentCue,
      tracks: {},
    }).make({
      init: () => ({}),
      view: () => {
        Video.renderChild(Intro, { from: 0, props: { wrong: 1 } })
        return null
      },
    })
    const snapshot = await Effect.runPromise(Video.prepare(BadProps, {}))
    expect(() => Video.render(snapshot, 0)).toThrow(/Invalid props/)
  })

  test("renderChild outside render throws SceneInvalid", () => {
    expect(() => Video.renderChild(Intro, { from: 0, props: { title: "x" } })).toThrow(SceneInvalid)
  })
})
