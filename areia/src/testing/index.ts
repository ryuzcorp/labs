import * as Effect from "effect/Effect"
import { FrameOutOfRange, Video } from "../index.ts"
import type { AnyTimeline, FrameSample, PrepareError, RequirementsOf, Snapshot } from "../index.ts"
import type { MarkerTagOf as EnumMarkerTagOf } from "../dom/timeline.ts"
import { createRng } from "../generator.ts"
import { asRecord, deepEqual, toJson } from "./equal.ts"
import { describeLocator, elementText, Locator, queryAll } from "./locator.ts"
import { shuffledOrder } from "./rng.ts"

export { Locator }

type Phantom<S, K extends string> = S extends { readonly [P in K]?: infer V } ? Exclude<V, undefined> : never

export type StateOf<S> = Phantom<S, "~state">

export type DerivedOf<S> = Phantom<S, "~derived">

export type KeyframesOf<S> = { readonly [K in keyof Phantom<S, "~keyframes">]: number }

export type MarkerTagOf<S> = EnumMarkerTagOf<Phantom<S, "~markers">>

export class VideoAssertionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "VideoAssertionError"
  }
}

export interface Story<S = AnyTimeline> {
  readonly frame: number
  readonly sample: FrameSample
  readonly node: unknown
  seek(frame: number): Story<S>
  expectDerived(partial: Partial<DerivedOf<S>>): Story<S>
  expectState(partial: Partial<StateOf<S>>): Story<S>
  expectKeyframes(partial: Partial<KeyframesOf<S>>): Story<S>
  expectMarkers(tags: readonly MarkerTagOf<S>[]): Story<S>
  expect(locator: Locator): {
    toExist(): Story<S>
    toHaveText(text: string): Story<S>
    not: {
      toExist(): Story<S>
    }
  }
}

const renderStory = <S extends AnyTimeline>(snapshot: Snapshot<S>, frame: number): Story<S> => {
  const rendered = Video.render(snapshot, frame)
  if (rendered instanceof FrameOutOfRange) {
    const definition = snapshot.timeline["~areia"]
    throw new VideoAssertionError(
      `frame ${frame} is out of range: timeline "${definition.name}" runs frames 0..${definition.duration - 1} (duration ${definition.duration})`,
    )
  }
  const { sample, node } = rendered
  const next = (): Story<S> => renderStory(snapshot, frame)
  const story: Story<S> = {
    frame,
    sample,
    node,
    seek: (target) => renderStory(snapshot, target),
    expectDerived: (partial) => {
      assertPartial(frame, "expectDerived", sample.derived, partial)
      return next()
    },
    expectState: (partial) => {
      assertPartial(frame, "expectState", sample.state, partial)
      return next()
    },
    expectKeyframes: (partial) => {
      assertPartial(frame, "expectKeyframes", sample.keyframes, partial)
      return next()
    },
    expectMarkers: (tags) => {
      const actual = sample.markers.map((marker) => marker._tag)
      if (actual.length !== tags.length || actual.some((tag, index) => tag !== tags[index])) {
        throw new VideoAssertionError(
          `frame ${frame}: expectMarkers mismatch: expected ${toJson(tags)}, actual ${toJson(actual)}`,
        )
      }
      return next()
    },
    expect: (locator) => {
      const matches = queryAll(node, locator)
      const target = `element ${describeLocator(locator)}`
      return {
        toExist: () => {
          if (matches.length === 0) {
            throw new VideoAssertionError(`frame ${frame}: expected ${target} to exist, but it was not found`)
          }
          return next()
        },
        toHaveText: (text) => {
          if (matches.length === 0) {
            throw new VideoAssertionError(
              `frame ${frame}: expected ${target} to have text ${toJson(text)}, but no such element exists`,
            )
          }
          if (!matches.some((match) => elementText(match) === text)) {
            throw new VideoAssertionError(
              `frame ${frame}: expected ${target} to have text ${toJson(text)}, actual: ${toJson(matches.map(elementText))}`,
            )
          }
          return next()
        },
        not: {
          toExist: () => {
            if (matches.length > 0) {
              throw new VideoAssertionError(
                `frame ${frame}: expected ${target} not to exist, but found ${matches.length}`,
              )
            }
            return next()
          },
        },
      }
    },
  }
  return story
}

const assertPartial = (frame: number, expectation: string, actual: unknown, partial: object): void => {
  const actualRecord = asRecord(actual)
  for (const key of Object.keys(partial)) {
    const expected = asRecord(partial)[key]
    const got = actualRecord[key]
    if (!deepEqual(got, expected)) {
      throw new VideoAssertionError(
        `frame ${frame}: ${expectation} mismatch for key ${toJson(key)}: expected ${toJson(expected)}, actual ${toJson(got)}`,
      )
    }
  }
}

export const VideoStory = {
  make: <S extends AnyTimeline>(
    timeline: S,
    rawParams: unknown,
  ): Effect.Effect<Story<S>, PrepareError, RequirementsOf<S>> =>
    Effect.map(Video.prepare(timeline, rawParams), (snapshot) => renderStory(snapshot, 0)),

  check: <S extends AnyTimeline>(
    timeline: S,
    rawParams: unknown,
    options?: { runs?: number; seed?: string },
  ): Effect.Effect<void, VideoAssertionError | PrepareError, RequirementsOf<S>> =>
    Effect.flatMap(Video.prepare(timeline, rawParams), (snapshot) => {
      const expected = Video.checksums(snapshot)
      const runs = options?.runs ?? 25
      const seed = options?.seed ?? "videostory"
      const name = snapshot.timeline["~areia"].name
      for (let run = 0; run < runs; run++) {
        const order = shuffledOrder(expected.length, createRng(`${name}/check/${seed}/${run}`))
        for (const frame of order) {
          const sample = Video.frameAt(snapshot, frame)
          if (sample instanceof FrameOutOfRange) {
            return Effect.fail(
              new VideoAssertionError(`frame ${frame}: frame out of range during check (run ${run})`),
            )
          }
          if (sample.hash !== expected[frame]) {
            return Effect.fail(
              new VideoAssertionError(
                `frame ${frame}: state hash mismatch on run ${run} (seed ${toJson(seed)}): expected ${toJson(expected[frame])}, actual: ${toJson(sample.hash)}`,
              ),
            )
          }
        }
      }
      return Effect.void
    }),
}
