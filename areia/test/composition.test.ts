import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { Composition } from "../src/composition.ts"
import { Track } from "../src/track.ts"
import { Timeline } from "../src/timeline.ts"
import { CompositionInvalid, FrameOutOfRange, PropsInvalid } from "../src/errors.ts"

const release = Composition.make("release", {
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 120,
  props: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  tracks: {
    entrance: Track.keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "outCubic" }]),
  },
  sample: ({ frame, input, tracks }) => ({
    ...input,
    opacity: tracks.entrance,
    offsetY: (1 - tracks.entrance) * 32,
    showLabel: Timeline.sequence({ from: 24, duration: 96 }, frame) !== undefined,
  }),
})

const prepareRelease = () => Effect.runPromise(Composition.prepare(release, { product: "Areia", headline: "Hi" }))

describe("spec composition", () => {
  test("frame 9 matches the spec values", async () => {
    const prepared = await prepareRelease()
    const result = Composition.sampleAt(prepared, 9)
    expect(result._tag).toBe("Success")
    if (result._tag !== "Success") return
    expect(result.value.opacity).toBe(0.875)
    expect(result.value.offsetY).toBe(4)
    expect(result.value.showLabel).toBe(false)
  })

  test("showLabel flips on at frame 24", async () => {
    const prepared = await prepareRelease()
    const at23 = Composition.sampleAt(prepared, 23)
    const at24 = Composition.sampleAt(prepared, 24)
    if (at23._tag !== "Success" || at24._tag !== "Success") {
      throw new Error("expected success samples")
    }
    expect(at23.value.showLabel).toBe(false)
    expect(at24.value.showLabel).toBe(true)
  })

  test("out-of-range frames return FrameOutOfRange", async () => {
    const prepared = await prepareRelease()
    for (const frame of [120, -1, 1.5]) {
      const result = Composition.sampleAt(prepared, frame)
      expect(result).toBeInstanceOf(FrameOutOfRange)
      if (result instanceof FrameOutOfRange) {
        expect(result.durationInFrames).toBe(120)
      }
      expect(Composition.inspectAt(prepared, frame)).toBeInstanceOf(FrameOutOfRange)
    }
  })

  test("sampling is pure across seeks", async () => {
    const prepared = await prepareRelease()
    const sequential: unknown[] = []
    for (let frame = 0; frame <= 9; frame++) {
      const result = Composition.sampleAt(prepared, frame)
      if (result._tag !== "Success") throw new Error(`frame ${frame} failed`)
      sequential.push(result.value)
    }
    const direct = Composition.sampleAt(prepared, 9)
    if (direct._tag !== "Success") throw new Error("frame 9 failed")
    expect(sequential[9]).toEqual(direct.value)
    const first50 = Composition.sampleAt(prepared, 50)
    Composition.sampleAt(prepared, 9)
    const second50 = Composition.sampleAt(prepared, 50)
    expect(second50).toEqual(first50)
  })

  test("inspectAt frame 9 reports the entrance track", async () => {
    const prepared = await prepareRelease()
    const inspected = Composition.inspectAt(prepared, 9)
    if (inspected._tag !== "Inspection") throw new Error("expected inspection")
    expect(inspected.frame).toBe(9)
    expect(inspected.time).toBe(9 / 30)
    expect(inspected.tracks["entrance"]?.value).toBe(0.875)
    expect(inspected.tracks["entrance"]?.easing).toBe("outCubic")
    expect(inspected.tracks["entrance"]?.segmentProgress).toBe(0.5)
    expect(inspected.tracks["entrance"]?.activeKeyframes.map((kf) => kf.frame)).toEqual([0, 18])
    const sampled = Composition.sampleAt(prepared, 9)
    if (sampled._tag !== "Success") throw new Error("expected success sample")
    expect(inspected.output).toEqual(sampled.value)
  })

  test("invalid props fail with PropsInvalid", async () => {
    const failure = await Effect.runPromise(Effect.flip(Composition.prepare(release, { product: 1 })))
    expect(failure._tag).toBe("PropsInvalid")
    expect(failure).toBeInstanceOf(PropsInvalid)
  })

  test("odd width throws CompositionInvalid", () => {
    expect(() =>
      Composition.make("bad", {
        width: 1919,
        height: 1080,
        fps: 30,
        durationInFrames: 120,
        props: Schema.Struct({ product: Schema.String }),
        tracks: {},
        sample: ({ input }) => input,
      }),
    ).toThrow(CompositionInvalid)
  })

  test("restore reuses the encoded input without re-decoding props", async () => {
    const prepared = await prepareRelease()
    const restored = await Effect.runPromise(Composition.restore(release, prepared.encodedInput))
    expect(restored.input).toEqual(prepared.input)
    expect(Composition.sampleAt(restored, 9)).toEqual(Composition.sampleAt(prepared, 9))
  })
})
