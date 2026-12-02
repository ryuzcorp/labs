import { describe, expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import { Marker, Video } from "../src/index.ts"
import { Timeline } from "../src/dom/index.ts"
import { jsx } from "../src/dom/jsx-runtime.ts"
import { ExportAborted, RenderFailed } from "../src/export/errors.ts"
import { exportVideo } from "../src/export/index.ts"
import type { Renderer, VideoSink } from "../src/export/index.ts"

const Empty = Marker.TaggedEnum({})

const Strip = Timeline.define({
  name: "Strip",
  resolution: { width: 64, height: 48 },
  frameRate: 30,
  duration: 6,
  params: Schema.Struct({}),
  state: Schema.Struct({ n: Schema.Number }),
  markers: Empty,
}).make({
  init: () => ({ n: 0 }),
  view: ({ frame }) => jsx("div", { children: String(frame) }),
})

const snapshot = await Effect.runPromise(Video.prepare(Strip, {}))

interface FakeRenderer extends Renderer {
  readonly draws: ReadonlyArray<number>
  readonly opens: () => number
  readonly disposes: () => number
}

const makeRenderer = (failAt?: number): FakeRenderer => {
  const draws: number[] = []
  let opens = 0
  let disposes = 0
  return {
    id: "fake",
    draws,
    opens: () => opens,
    disposes: () => disposes,
    open: async (size) => {
      opens += 1
      return {
        draw: async (_node, sample) => {
          draws.push(sample.frame)
          if (failAt === sample.frame) throw new Error(`draw boom at ${String(sample.frame)}`)
          return {
            kind: "rgba",
            data: new Uint8Array(size.width * size.height * 4),
            width: size.width,
            height: size.height,
          }
        },
        dispose: () => {
          disposes += 1
        },
      }
    },
  }
}

interface FakeSink extends VideoSink {
  readonly adds: ReadonlyArray<{ readonly timestamp: number; readonly duration: number }>
  readonly finished: () => number
  readonly cancelled: () => number
}

const makeSink = (failAtAdd?: number): FakeSink => {
  const adds: { readonly timestamp: number; readonly duration: number }[] = []
  let finished = 0
  let cancelled = 0
  return {
    adds,
    finished: () => finished,
    cancelled: () => cancelled,
    add: async (_frame, timestamp, duration) => {
      if (adds.length === failAtAdd) throw new Error("sink boom")
      adds.push({ timestamp, duration })
    },
    finish: async () => {
      finished += 1
    },
    cancel: async () => {
      cancelled += 1
    },
  }
}

describe("exportVideo loop contract", () => {
  test("renders every frame in order with relative timestamps", async () => {
    const renderer = makeRenderer()
    const sink = makeSink()
    const report = await exportVideo({ snapshot, renderer, sink })
    expect(renderer.draws).toEqual([0, 1, 2, 3, 4, 5])
    expect(sink.adds.map((entry) => entry.timestamp)).toEqual([0, 1 / 30, 2 / 30, 3 / 30, 4 / 30, 5 / 30])
    expect(sink.adds.map((entry) => entry.duration)).toEqual([1 / 30, 1 / 30, 1 / 30, 1 / 30, 1 / 30, 1 / 30])
    expect(report).toEqual({
      frames: 6,
      hashes: Video.checksums(snapshot),
      renderer: "fake",
      codec: "avc",
    })
    expect(sink.finished()).toBe(1)
    expect(sink.cancelled()).toBe(0)
    expect(renderer.disposes()).toBe(1)
  })

  test("honors from/to with timestamps relative to from", async () => {
    const renderer = makeRenderer()
    const sink = makeSink()
    const report = await exportVideo({ snapshot, renderer, sink, from: 2, to: 5 })
    expect(renderer.draws).toEqual([2, 3, 4])
    expect(sink.adds.map((entry) => entry.timestamp)).toEqual([0, 1 / 30, 2 / 30])
    expect(report.frames).toBe(3)
    expect(report.hashes).toEqual(Video.checksums(snapshot).slice(2, 5))
    expect(sink.finished()).toBe(1)
    expect(renderer.disposes()).toBe(1)
  })

  test("onFrame throw cancels the sink and rethrows", async () => {
    const renderer = makeRenderer()
    const sink = makeSink()
    const failure = new Error("hash mismatch at frame 1")
    const thrown = await exportVideo({
      snapshot,
      renderer,
      sink,
      onFrame: (_sample, index) => {
        if (index === 1) throw failure
      },
    }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(thrown).toBe(failure)
    expect(renderer.draws).toEqual([0, 1])
    expect(sink.adds).toHaveLength(1)
    expect(sink.cancelled()).toBe(1)
    expect(sink.finished()).toBe(0)
    expect(renderer.disposes()).toBe(1)
  })

  test("aborted signal mid-export cancels and throws ExportAborted", async () => {
    const renderer = makeRenderer()
    const sink = makeSink()
    const controller = new AbortController()
    const thrown = await exportVideo({
      snapshot,
      renderer,
      sink,
      signal: controller.signal,
      onFrame: (_sample, index) => {
        if (index === 0) controller.abort()
      },
    }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(thrown).toBeInstanceOf(ExportAborted)
    expect(renderer.draws).toEqual([0])
    expect(sink.cancelled()).toBe(1)
    expect(sink.finished()).toBe(0)
    expect(renderer.disposes()).toBe(1)
  })

  test("already-aborted signal throws before the first frame", async () => {
    const renderer = makeRenderer()
    const sink = makeSink()
    const controller = new AbortController()
    controller.abort()
    const thrown = await exportVideo({ snapshot, renderer, sink, signal: controller.signal }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(thrown).toBeInstanceOf(ExportAborted)
    expect(renderer.draws).toEqual([])
    expect(sink.cancelled()).toBe(1)
    expect(renderer.disposes()).toBe(1)
  })

  test("renderer error becomes RenderFailed naming the frame", async () => {
    const renderer = makeRenderer(3)
    const sink = makeSink()
    const thrown = await exportVideo({ snapshot, renderer, sink }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(thrown).toBeInstanceOf(RenderFailed)
    expect((thrown as RenderFailed).frame).toBe(3)
    expect((thrown as RenderFailed).message).toContain("3")
    expect(sink.cancelled()).toBe(1)
    expect(sink.finished()).toBe(0)
    expect(renderer.disposes()).toBe(1)
  })

  test("sink error cancels and rethrows with the surface disposed", async () => {
    const renderer = makeRenderer()
    const sink = makeSink(1)
    const thrown = await exportVideo({ snapshot, renderer, sink }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(thrown).toBeInstanceOf(Error)
    expect((thrown as Error).message).toBe("sink boom")
    expect(sink.cancelled()).toBe(1)
    expect(sink.finished()).toBe(0)
    expect(renderer.disposes()).toBe(1)
  })
})
