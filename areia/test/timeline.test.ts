import { describe, expect, test } from "bun:test"
import { Timeline } from "../src/timeline.ts"
import { CompositionInvalid } from "../src/errors.ts"

describe("Timeline.sequence", () => {
  test("maps a frame inside the window to a local frame", () => {
    expect(Timeline.sequence({ from: 24, duration: 96 }, 24)).toBe(0)
    expect(Timeline.sequence({ from: 24, duration: 96 }, 30)).toBe(6)
    expect(Timeline.sequence({ from: 24, duration: 96 }, 119)).toBe(95)
  })

  test("returns undefined outside the window", () => {
    expect(Timeline.sequence({ from: 24, duration: 96 }, 23)).toBeUndefined()
    expect(Timeline.sequence({ from: 24, duration: 96 }, 120)).toBeUndefined()
    expect(Timeline.sequence({ from: 24, duration: 96 }, 500)).toBeUndefined()
    expect(Timeline.sequence({ from: 0, duration: 10 }, -1)).toBeUndefined()
  })

  test("nests by feeding a parent local frame into a child window", () => {
    const parent = Timeline.sequence({ from: 10, duration: 50 }, 30)
    expect(parent).toBe(20)
    expect(Timeline.sequence({ from: 5, duration: 20 }, parent!)).toBe(15)
    expect(Timeline.sequence({ from: 25, duration: 10 }, parent!)).toBeUndefined()
  })

  test("rejects invalid windows", () => {
    expect(() => Timeline.sequence({ from: -1, duration: 10 }, 0)).toThrow(CompositionInvalid)
    expect(() => Timeline.sequence({ from: 1.5, duration: 10 }, 2)).toThrow(CompositionInvalid)
    expect(() => Timeline.sequence({ from: 0, duration: 0 }, 0)).toThrow(CompositionInvalid)
    expect(() => Timeline.sequence({ from: 0, duration: -3 }, 0)).toThrow(CompositionInvalid)
    expect(() => Timeline.sequence({ from: 0, duration: 2.5 }, 1)).toThrow(CompositionInvalid)
  })
})
