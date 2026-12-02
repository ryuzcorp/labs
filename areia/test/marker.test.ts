import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Marker } from "../src/marker.ts"
import { TimelineInvalid } from "../src/errors.ts"

const ReleaseMarker = Marker.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

describe("Marker.TaggedEnum", () => {
  test("exposes tags and a schema", () => {
    expect([...ReleaseMarker.tags]).toEqual(["LabelShown", "Pulsed"])
    expect(ReleaseMarker.LabelShown.tag).toBe("LabelShown")
    expect(ReleaseMarker.Pulsed.tag).toBe("Pulsed")
    const decoded = Schema.decodeUnknownSync(ReleaseMarker.schema)({ _tag: "Pulsed", strength: 2 })
    expect(decoded).toEqual({ _tag: "Pulsed", strength: 2 })
  })

  test("constructs no-arg and payload markers", () => {
    expect(ReleaseMarker.LabelShown()).toEqual({ _tag: "LabelShown" })
    expect(ReleaseMarker.Pulsed({ strength: 3 })).toEqual({ _tag: "Pulsed", strength: 3 })
  })

  test("rejects invalid payloads with TimelineInvalid", () => {
    const loose = ReleaseMarker.Pulsed as (payload: unknown) => unknown
    expect(() => loose({ strength: "hard" })).toThrow(TimelineInvalid)
    expect(() => loose({})).toThrow(TimelineInvalid)
  })

  test("an empty enum declares a timeline without markers", () => {
    const none = Marker.TaggedEnum({})
    expect(none.tags).toEqual([])
  })
})

describe("Marker.at", () => {
  test("records frame and marker", () => {
    const marker = ReleaseMarker.LabelShown()
    expect(Marker.at(24, marker)).toEqual({ frame: 24, marker })
  })
})

describe("Marker.after", () => {
  test("records trigger tag, delay and factory", () => {
    const rule = Marker.after(ReleaseMarker.LabelShown, 12, () => ReleaseMarker.Pulsed({ strength: 1 }))
    expect(rule.triggerTag).toBe("LabelShown")
    expect(rule.delay).toBe(12)
    expect(rule.make(ReleaseMarker.LabelShown())).toEqual({ _tag: "Pulsed", strength: 1 })
  })

  test("passes the trigger value to the factory", () => {
    const rule = Marker.after(ReleaseMarker.Pulsed, 4, (trigger) => ReleaseMarker.Pulsed({ strength: trigger.strength + 1 })
    )
    expect(rule.make({ _tag: "Pulsed", strength: 1 })).toEqual({ _tag: "Pulsed", strength: 2 })
  })
})
