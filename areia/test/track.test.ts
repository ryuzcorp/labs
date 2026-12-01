import { describe, expect, test } from "bun:test"
import { Track } from "../src/track.ts"
import type { Keyframe } from "../src/track.ts"
import { TrackInvalid } from "../src/errors.ts"

describe("Track.keyframes", () => {
  test("holds the first value at and before the first frame", () => {
    const track = Track.keyframes([{ frame: 5, value: 2 }, { frame: 10, value: 4 }])
    expect(track.sample(0)).toBe(2)
    expect(track.sample(5)).toBe(2)
    const inspected = track.inspect(0)
    expect(inspected.value).toBe(2)
    expect(inspected.easing).toBe("hold")
    expect(inspected.segmentProgress).toBe(0)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([5])
  })

  test("holds the last value at and after the last frame", () => {
    const track = Track.keyframes([{ frame: 0, value: 1 }, { frame: 10, value: 7 }])
    expect(track.sample(10)).toBe(7)
    expect(track.sample(999)).toBe(7)
    const inspected = track.inspect(999)
    expect(inspected.easing).toBe("hold")
    expect(inspected.segmentProgress).toBe(1)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([10])
  })

  test("interpolates linearly by default", () => {
    const track = Track.keyframes([{ frame: 0, value: 0 }, { frame: 10, value: 20 }])
    expect(track.sample(5)).toBe(10)
    const inspected = track.inspect(5)
    expect(inspected.easing).toBe("linear")
    expect(inspected.segmentProgress).toBe(0.5)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([0, 10])
  })

  test("applies outCubic easing from the target keyframe", () => {
    const track = Track.keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "outCubic" }])
    expect(track.sample(9)).toBe(0.875)
    const inspected = track.inspect(9)
    expect(inspected.value).toBe(0.875)
    expect(inspected.easing).toBe("outCubic")
    expect(inspected.segmentProgress).toBe(0.5)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([0, 18])
  })

  test("reports an interior keyframe hit with zero progress", () => {
    const track = Track.keyframes([
      { frame: 0, value: 0 },
      { frame: 10, value: 5, ease: "outCubic" },
      { frame: 20, value: 10 },
    ])
    expect(track.sample(10)).toBe(5)
    const inspected = track.inspect(10)
    expect(inspected.value).toBe(5)
    expect(inspected.easing).toBe("outCubic")
    expect(inspected.segmentProgress).toBe(0)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([10])
  })

  test("rejects invalid keyframe lists", () => {
    expect(() => Track.keyframes([])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: -1, value: 0 }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 1.5, value: 0 }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 0, value: Number.NaN }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 0, value: Number.POSITIVE_INFINITY }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 0, value: 0 }, { frame: 0, value: 1 }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 10, value: 0 }, { frame: 5, value: 1 }])).toThrow(TrackInvalid)
    expect(() => Track.keyframes([{ frame: 0, value: 0, ease: "smooth" }] as unknown as Keyframe[])).toThrow(TrackInvalid)
  })
})
