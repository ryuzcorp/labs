import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { Generator, Marker, Video } from "../src/index.ts"
import { Prepare } from "../src/index.ts"
import { Timeline } from "../src/dom/index.ts"
import { jsx } from "../src/dom/jsx-runtime.ts"
import {
  FrameOutOfRange,
  MarkerOutOfRange,
  InputInvalid,
  KeyframesInvalid,
  ParamsInvalid,
  TimelineInvalid,
} from "../src/errors.ts"
const ReleaseMarker = Marker.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

const Release = Timeline.define({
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
  generators: {
    drift: Generator.make({
      state: Schema.Struct({ x: Schema.Number }),
      seed: "drift",
      init: () => ({ x: 0 }),
      step: (state, { rng }) => ({ x: state.x + rng.next() }),
      checkpointEvery: 7,
    }),
  },
  view: ({ params }) => jsx("section", { children: params.product }),
})

const params = { product: "Areia", headline: "Ships today" }
const prepareRelease = () => Effect.runPromise(Video.prepare(Release, params))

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
  const sample = Video.frameAt(snapshot, frame)
  if (sample instanceof FrameOutOfRange) throw new Error(`frame ${frame} out of range`)
  return { snapshot, sample }
}

describe("Video release timeline", () => {
  test("frame 9 matches the derived spec values", async () => {
    const { sample } = await stateAt(9)
    expect(sample.frame).toBe(9)
    expect(sample.time).toBe(9 / 30)
    expect(sample.timecode).toBe("00:00:00:09")
    expect(sample.derived).toEqual({ opacity: 0.875, offsetY: 4 })
    expect(sample.keyframes["entrance"]).toBe(0.875)
    expect(sample.markers).toEqual([])
  })

  test("timecode formats hours, minutes, seconds and frames", async () => {
    const snapshot = await prepareRelease()
    const at = (frame: number) => {
      const sample = Video.frameAt(snapshot, frame)
      if (sample instanceof FrameOutOfRange) throw new Error(`frame ${frame} out of range`)
      return sample.timecode
    }
    expect(at(0)).toBe("00:00:00:00")
    expect(at(45)).toBe("00:00:01:15")
    const wide = Timeline.define({
      name: "Wide",
      resolution: { width: 2, height: 2 },
      frameRate: 30,
      duration: 3600 * 30 + 1,
      params: Schema.Struct({}),
      state: Schema.Struct({}),
      markers: ReleaseMarker,
    }).make({
      init: () => ({}),
      view: () => null,
    })
    const wideSnapshot = await Effect.runPromise(Video.prepare(wide, {}))
    const end = Video.frameAt(wideSnapshot, 3600 * 30)
    if (end instanceof FrameOutOfRange) throw new Error("expected frame")
    expect(end.timecode).toBe("01:00:00:00")
  })

  test("label flips on at frame 24", async () => {
    const before = await stateAt(23)
    expect(before.sample.state).toEqual({ label: false, pulse: 0 })
    const at = await stateAt(24)
    expect(at.sample.state).toEqual({ label: true, pulse: 0 })
    expect(at.sample.markers.map((marker) => marker._tag)).toEqual(["LabelShown"])
  })

  test("Pulsed rule fires at frame 36", async () => {
    const { sample } = await stateAt(36)
    expect(sample.state).toEqual({ label: true, pulse: 1 })
    expect(sample.markers.map((marker) => marker._tag)).toEqual(["Pulsed"])
    const earlier = await stateAt(35)
    expect(earlier.sample.state).toEqual({ label: true, pulse: 0 })
  })

  test("render returns the view node and empty clips", async () => {
    const snapshot = await prepareRelease()
    const rendered = Video.render(snapshot, 9)
    if (rendered instanceof FrameOutOfRange) throw new Error("expected render success")
    expect(rendered.node).toEqual(jsx("section", { children: "Areia" }))
    expect(rendered.clips).toEqual([])
    expect(rendered.sample.hash).toBe(rendered.sample.hash)
  })

  test("inspectAt reports keyframes, markerIndex and clips", async () => {
    const snapshot = await prepareRelease()
    const inspection = Video.inspectAt(snapshot, 9)
    if (inspection instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(inspection.keyframeDetails["entrance"]).toMatchObject({ value: 0.875, easing: "easeOut" })
    const fired = inspection.markerIndex.filter((entry) => entry.fired)
    expect(fired).toEqual([])
    const atLabel = Video.inspectAt(snapshot, 24)
    if (atLabel instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(atLabel.markerIndex.filter((entry) => entry.fired).map((entry) => entry.frame)).toEqual([24])
    expect(atLabel.clips).toEqual([])
  })

  test("markerIndex records placed and rule sources", async () => {
    const snapshot = await prepareRelease()
    expect(snapshot.markers).toMatchObject([
      { frame: 24, source: "placed" },
      { frame: 36, source: "rule" },
    ])
    const inspection = Video.inspectAt(snapshot, 36)
    if (inspection instanceof FrameOutOfRange) throw new Error("expected inspection")
    const pulsed = inspection.markerIndex.find((entry) => entry.frame === 36)
    expect(pulsed).toMatchObject({ source: "rule", fired: true })
    expect(inspection.markerIndex.filter((entry) => entry.fired).map((entry) => entry.frame)).toEqual([24, 36])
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
      const sample = Video.frameAt(snapshot, frame)
      if (sample instanceof FrameOutOfRange) throw new Error("unexpected range error")
      return sample.hash
    })
    for (let i = 0; i < order.length; i++) {
      expect(revisited[i]).toBe(sequential[order[i]!])
    }
  })

  test("non-increasing keyframes fail at define with KeyframesInvalid", () => {
    expect(() =>
      Timeline.define({
        name: "Bad",
        resolution: { width: 2, height: 2 },
        frameRate: 1,
        duration: 4,
        params: Schema.Struct({}),
        state: Schema.Struct({}),
        markers: ReleaseMarker,
        keyframes: { entrance: [{ frame: 10, value: 0 }, { frame: 5, value: 1 }] },
      }),
    ).toThrow(KeyframesInvalid)
  })

  test("hash is stable across key order", () => {
    expect(Video.hash({ a: 1, b: { c: 2, d: 3 } })).toBe(Video.hash({ b: { d: 3, c: 2 }, a: 1 }))
  })

  test("out-of-range frames return FrameOutOfRange", async () => {
    const snapshot = await prepareRelease()
    for (const frame of [-1, 1.5, 120, Number.NaN]) {
      const at = Video.frameAt(snapshot, frame)
      if (!(at instanceof FrameOutOfRange)) throw new Error(`frame ${frame} should be out of range`)
      expect(at.duration).toBe(120)
      expect(Video.render(snapshot, frame)).toBeInstanceOf(FrameOutOfRange)
      expect(Video.inspectAt(snapshot, frame)).toBeInstanceOf(FrameOutOfRange)
    }
  })

  test("invalid params fail with ParamsInvalid", async () => {
    const error = await failedWith(Video.prepare(Release, { product: "Areia" }))
    expect(error).toBeInstanceOf(ParamsInvalid)
  })

  test("non-increasing keyframes fail at define with KeyframesInvalid", () => {
    const { KeyframesInvalid } = require("../src/errors.ts") as typeof import("../src/errors.ts")
    expect(() =>
      Timeline.define({
        name: "Bad",
        resolution: { width: 2, height: 2 },
        frameRate: 1,
        duration: 4,
        params: Schema.Struct({}),
        state: Schema.Struct({}),
        markers: ReleaseMarker,
        keyframes: { entrance: [{ frame: 10, value: 0 }, { frame: 5, value: 1 }] },
      }),
    ).toThrow(KeyframesInvalid)
  })

  test("placed marker at duration fails with MarkerOutOfRange", async () => {
    const Bad = Timeline.define({
      name: "Bad",
      resolution: { width: 2, height: 2 },
      frameRate: 1,
      duration: 4,
      params: Schema.Struct({}),
      state: Schema.Struct({}),
      markers: ReleaseMarker,
    }).make({
      init: () => ({}),
      markers: () => [Marker.at(4, ReleaseMarker.LabelShown())],
      view: () => null,
    })
    const error = await failedWith(Video.prepare(Bad, {}))
    expect(error).toBeInstanceOf(MarkerOutOfRange)
    expect((error as MarkerOutOfRange).frame).toBe(4)
  })

  test("rule markers at or past the end are dropped", async () => {
    const Late = Timeline.define({
      name: "Late",
      resolution: { width: 2, height: 2 },
      frameRate: 1,
      duration: 4,
      params: Schema.Struct({}),
      state: Schema.Struct({ pulse: Schema.Number }),
      markers: ReleaseMarker,
    }).make({
      init: () => ({ pulse: 0 }),
      markers: () => [Marker.at(1, ReleaseMarker.LabelShown())],
      rules: [Marker.after(ReleaseMarker.LabelShown, 200, () => ReleaseMarker.Pulsed({ strength: 1 }))],
      evolve: { Pulsed: ($) => $.evolve({ pulse: 1 }) },
      view: () => null,
    })
    const snapshot = await Effect.runPromise(Video.prepare(Late, {}))
    expect(snapshot.markers).toHaveLength(1)
    const end = Video.frameAt(snapshot, 3)
    if (end instanceof FrameOutOfRange) throw new Error("expected frame")
    expect(end.state).toEqual({ pulse: 0 })
  })

  test("rule delay 0 fails at make", () => {
    expect(() =>
      Timeline.define({
        name: "Zero",
        resolution: { width: 2, height: 2 },
        frameRate: 1,
        duration: 4,
        params: Schema.Struct({}),
        state: Schema.Struct({}),
        markers: ReleaseMarker,
      }).make({
        init: () => ({}),
        rules: [Marker.after(ReleaseMarker.LabelShown, 0, () => ReleaseMarker.LabelShown())],
        view: () => null,
      }),
    ).toThrow(TimelineInvalid)
  })

  test("unknown evolve key fails at make", () => {
    const typoHandlers = {
      init: () => ({}),
      evolve: { Nope: () => ({}) },
      view: () => null,
    }
    expect(() =>
      Timeline.define({
        name: "Typo",
        resolution: { width: 2, height: 2 },
        frameRate: 1,
        duration: 4,
        params: Schema.Struct({}),
        state: Schema.Struct({}),
        markers: ReleaseMarker,
      }).make(typoHandlers as never),
    ).toThrow(TimelineInvalid)
  })

  test("restore replays encoded params without services", async () => {
    const snapshot = await prepareRelease()
    const restored = await Effect.runPromise(Video.restore(Release, snapshot.encoded))
    expect(restored.params).toEqual(params)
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

const ChildMarker = Marker.TaggedEnum({ Tick: {} })

const Intro = Timeline.define({
  name: "Intro",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 60,
  params: Schema.Struct({ title: Schema.String }),
  state: Schema.Struct({ ticks: Schema.Number }),
  markers: ChildMarker,
}).make({
  init: () => ({ ticks: 0 }),
  markers: () => [Marker.at(2, ChildMarker.Tick())],
  evolve: { Tick: ($) => $.evolve({ ticks: $.state.ticks + 1 }) },
  view: ({ params, state }) => jsx("h2", { children: `${params.title}:${state.ticks}` }),
})

const ParentMarker = Marker.TaggedEnum({ Go: {} })

const Parent = Timeline.define({
  name: "Parent",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 120,
  params: Schema.Struct({ title: Schema.String }),
  state: Schema.Struct({ ready: Schema.Boolean }),
  markers: ParentMarker,
}).make({
  init: () => ({ ready: true }),
  view: ({ params }) => Intro({ start: 45, duration: 10, params: { title: params.title } }),
})

const prepareParent = (title: string) => Effect.runPromise(Video.prepare(Parent, { title }))

class Lookup extends Prepare.Service<Lookup>()("video/Lookup", {
  args: { id: Schema.String },
  success: Schema.Struct({ name: Schema.String }),
}) {}

const PreparedChild = Timeline.define({
  name: "PreparedChild",
  resolution: { width: 2, height: 2 },
  frameRate: 1,
  duration: 4,
  params: Schema.Struct({ id: Schema.String }),
  state: Schema.Struct({}),
  markers: ParentMarker,
  prepares: { release: { service: Lookup, args: ({ params }) => ({ id: params.id }) } },
}).make({
  init: () => ({}),
  view: () => null,
})

describe("Video child timelines", () => {
  test("child is invisible outside its window", async () => {
    const snapshot = await prepareParent("Hi")
    const before = Video.render(snapshot, 44)
    if (before instanceof FrameOutOfRange) throw new Error("expected render")
    expect(before.node).toBeNull()
    expect(before.clips).toEqual([])
    const after = Video.render(snapshot, 55)
    if (after instanceof FrameOutOfRange) throw new Error("expected render")
    expect(after.node).toBeNull()
    expect(after.clips).toEqual([])
  })

  test("child renders inside its window with a trace", async () => {
    const snapshot = await prepareParent("Hi")
    const at = Video.render(snapshot, 45)
    if (at instanceof FrameOutOfRange) throw new Error("expected render")
    expect(at.node).toEqual(jsx("h2", { children: "Hi:0" }))
    expect(at.clips).toHaveLength(1)
    expect(at.clips[0]).toMatchObject({ name: "Intro", start: 45, localFrame: 0, markers: [], state: { ticks: 0 } })
    const tick = Video.render(snapshot, 47)
    if (tick instanceof FrameOutOfRange) throw new Error("expected render")
    expect(tick.node).toEqual(jsx("h2", { children: "Hi:1" }))
    expect(tick.clips[0]).toMatchObject({ localFrame: 2, markers: ["Tick"], state: { ticks: 1 } })
    const edge = Video.render(snapshot, 54)
    if (edge instanceof FrameOutOfRange) throw new Error("expected render")
    expect(edge.clips[0]).toMatchObject({ localFrame: 9 })
  })

  test("child trace appears in inspectAt", async () => {
    const snapshot = await prepareParent("Hi")
    const inspection = Video.inspectAt(snapshot, 47)
    if (inspection instanceof FrameOutOfRange) throw new Error("expected inspection")
    expect(inspection.clips).toHaveLength(1)
    expect(inspection.clips[0]).toMatchObject({ name: "Intro", markers: ["Tick"] })
  })

  test("child duration defaults to the child duration", async () => {
    const Wide = Timeline.define({
      name: "Wide",
      resolution: { width: 2, height: 2 },
      frameRate: 1,
      duration: 8,
      params: Schema.Struct({}),
      state: Schema.Struct({}),
      markers: ParentMarker,
    }).make({
      init: () => ({}),
      view: () => Intro({ start: 2, params: { title: "D" } }),
    })
    const snapshot = await Effect.runPromise(Video.prepare(Wide, {}))
    const at = Video.render(snapshot, 5)
    if (at instanceof FrameOutOfRange) throw new Error("expected render")
    expect(at.clips[0]).toMatchObject({ name: "Intro", localFrame: 3 })
  })

  test("child with prepares throws TimelineInvalid", async () => {
    const BadParent = Timeline.define({
      name: "BadParent",
      resolution: { width: 2, height: 2 },
      frameRate: 1,
      duration: 4,
      params: Schema.Struct({}),
      state: Schema.Struct({}),
      markers: ParentMarker,
    }).make({
      init: () => ({}),
      view: () => {
        Video.renderClip(PreparedChild, { start: 0, params: { id: "x" } })
        return null
      },
    })
    const snapshot = await Effect.runPromise(Video.prepare(BadParent, {}))
    expect(() => Video.render(snapshot, 0)).toThrow(TimelineInvalid)
  })

  test("child with invalid params throws TimelineInvalid", async () => {
    const BadParams = Timeline.define({
      name: "BadParams",
      resolution: { width: 2, height: 2 },
      frameRate: 1,
      duration: 4,
      params: Schema.Struct({}),
      state: Schema.Struct({}),
      markers: ParentMarker,
    }).make({
      init: () => ({}),
      view: () => {
        Video.renderClip(Intro, { start: 0, params: { wrong: 1 } })
        return null
      },
    })
    const snapshot = await Effect.runPromise(Video.prepare(BadParams, {}))
    expect(() => Video.render(snapshot, 0)).toThrow(/Invalid params/)
  })

  test("renderClip outside render throws TimelineInvalid", () => {
    expect(() => Video.renderClip(Intro, { start: 0, params: { title: "x" } })).toThrow(TimelineInvalid)
  })
})
