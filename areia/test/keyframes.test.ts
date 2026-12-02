import { describe, expect, test } from "bun:test"
import { curve } from "../src/keyframes.ts"
import type { Keyframe } from "../src/keyframes.ts"
import { KeyframesInvalid } from "../src/errors.ts"

describe("curve", () => {
  test("holds the first value at and before the first frame", () => {
    const entrance = curve([{ frame: 5, value: 2 }, { frame: 10, value: 4 }])
    expect(entrance.sample(0)).toBe(2)
    expect(entrance.sample(5)).toBe(2)
    const inspected = entrance.inspect(0)
    expect(inspected.value).toBe(2)
    expect(inspected.easing).toBe("hold")
    expect(inspected.segmentProgress).toBe(0)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([5])
  })

  test("holds the last value at and after the last frame", () => {
    const entrance = curve([{ frame: 0, value: 1 }, { frame: 10, value: 7 }])
    expect(entrance.sample(10)).toBe(7)
    expect(entrance.sample(999)).toBe(7)
    const inspected = entrance.inspect(999)
    expect(inspected.easing).toBe("hold")
    expect(inspected.segmentProgress).toBe(1)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([10])
  })

  test("interpolates linearly by default", () => {
    const entrance = curve([{ frame: 0, value: 0 }, { frame: 10, value: 20 }])
    expect(entrance.sample(5)).toBe(10)
    const inspected = entrance.inspect(5)
    expect(inspected.easing).toBe("linear")
    expect(inspected.segmentProgress).toBe(0.5)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([0, 10])
  })

  test("applies easeOut easing from the target keyframe", () => {
    const entrance = curve([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "easeOut" }])
    expect(entrance.sample(9)).toBe(0.875)
    const inspected = entrance.inspect(9)
    expect(inspected.value).toBe(0.875)
    expect(inspected.easing).toBe("easeOut")
    expect(inspected.segmentProgress).toBe(0.5)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([0, 18])
  })

  test("reports an interior keyframe hit with zero progress", () => {
    const entrance = curve([
      { frame: 0, value: 0 },
      { frame: 10, value: 5, ease: "easeOut" },
      { frame: 20, value: 10 },
    ])
    expect(entrance.sample(10)).toBe(5)
    const inspected = entrance.inspect(10)
    expect(inspected.value).toBe(5)
    expect(inspected.easing).toBe("easeOut")
    expect(inspected.segmentProgress).toBe(0)
    expect(inspected.activeKeyframes.map((kf) => kf.frame)).toEqual([10])
  })

  test("rejects invalid keyframe lists", () => {
    expect(() => curve([])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: -1, value: 0 }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 1.5, value: 0 }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 0, value: Number.NaN }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 0, value: Number.POSITIVE_INFINITY }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 0, value: 0 }, { frame: 0, value: 1 }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 10, value: 0 }, { frame: 5, value: 1 }])).toThrow(KeyframesInvalid)
    expect(() => curve([{ frame: 0, value: 0, ease: "smooth" }] as unknown as Keyframe[])).toThrow(KeyframesInvalid)
  })
})
