import * as Effect from "effect/Effect"
import { FrameOutOfRange, Video } from "../index.ts"
import type { AnyScene, FrameState, PrepareError, RequirementsOf, Snapshot } from "../index.ts"
import type { CueTagOf as EnumCueTagOf } from "../dom/scene.ts"
import { createRng } from "../simulation.ts"
import { asRecord, deepEqual, toJson } from "./equal.ts"
import { describeLocator, elementText, Locator, queryAll } from "./locator.ts"
import { shuffledOrder } from "./rng.ts"

export { Locator }

type Phantom<S, K extends string> = S extends { readonly [P in K]?: infer V } ? Exclude<V, undefined> : never

export type ModelOf<S> = Phantom<S, "~model">

export type DerivedOf<S> = Phantom<S, "~derived">

export type TracksOf<S> = { readonly [K in keyof Phantom<S, "~tracks">]: number }

export type CueTagOf<S> = EnumCueTagOf<Phantom<S, "~cue">>

export class VideoAssertionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "VideoAssertionError"
  }
}

export interface Story<S = AnyScene> {
  readonly frame: number
  readonly state: FrameState
  readonly node: unknown
  seek(frame: number): Story<S>
  expectDerived(partial: Partial<DerivedOf<S>>): Story<S>
  expectModel(partial: Partial<ModelOf<S>>): Story<S>
  expectTracks(partial: Partial<TracksOf<S>>): Story<S>
  expectCues(tags: readonly CueTagOf<S>[]): Story<S>
  expect(locator: Locator): {
    toExist(): Story<S>
    toHaveText(text: string): Story<S>
    readonly not: { toExist(): Story<S> }
  }
}

const renderStory = <S extends AnyScene>(snapshot: Snapshot<S>, frame: number): Story<S> => {
  const rendered = Video.render(snapshot, frame)
  if (rendered instanceof FrameOutOfRange) {
    const definition = snapshot.scene["~areia"]
    throw new VideoAssertionError(
      `frame ${frame} is out of range: scene "${definition.name}" runs frames 0..${definition.duration - 1} (duration ${definition.duration})`,
    )
  }
  const { state, node } = rendered
  const next = (): Story<S> => renderStory(snapshot, frame)
  const story: Story<S> = {
    frame,
    state,
    node,
    seek: (target) => renderStory(snapshot, target),
    expectDerived: (partial) => {
      assertPartial(frame, "expectDerived", state.derived, partial)
      return next()
    },
    expectModel: (partial) => {
      assertPartial(frame, "expectModel", state.model, partial)
      return next()
    },
    expectTracks: (partial) => {
      assertPartial(frame, "expectTracks", state.tracks, partial)
      return next()
    },
    expectCues: (tags) => {
      const actual = state.cues.map((cue) => cue._tag)
      if (actual.length !== tags.length || actual.some((tag, index) => tag !== tags[index])) {
        throw new VideoAssertionError(
          `frame ${frame}: expectCues mismatch: expected ${toJson(tags)}, actual ${toJson(actual)}`,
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
  make: <S extends AnyScene>(
    scene: S,
    rawProps: unknown,
  ): Effect.Effect<Story<S>, PrepareError, RequirementsOf<S>> =>
    Effect.map(Video.prepare(scene, rawProps), (snapshot) => renderStory(snapshot, 0)),

  check: <S extends AnyScene>(
    scene: S,
    rawProps: unknown,
    options?: { runs?: number; seed?: string },
  ): Effect.Effect<void, VideoAssertionError | PrepareError, RequirementsOf<S>> =>
    Effect.flatMap(Video.prepare(scene, rawProps), (snapshot) => {
      const expected = Video.checksums(snapshot)
      const runs = options?.runs ?? 25
      const seed = options?.seed ?? "videostory"
      const name = snapshot.scene["~areia"].name
      for (let run = 0; run < runs; run++) {
        const order = shuffledOrder(expected.length, createRng(`${name}/check/${seed}/${run}`))
        for (const frame of order) {
          const state = Video.frameAt(snapshot, frame)
          if (state instanceof FrameOutOfRange) {
            return Effect.fail(
              new VideoAssertionError(`frame ${frame}: frame out of range during check (run ${run})`),
            )
          }
          if (state.hash !== expected[frame]) {
            return Effect.fail(
              new VideoAssertionError(
                `frame ${frame}: state hash mismatch on run ${run} (seed ${toJson(seed)}): expected ${toJson(expected[frame])}, actual ${toJson(state.hash)}`,
              ),
            )
          }
        }
      }
      return Effect.void
    }),
}
