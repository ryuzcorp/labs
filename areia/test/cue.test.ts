import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { Cue } from "../src/cue.ts"
import { SceneInvalid } from "../src/errors.ts"

const ReleaseCue = Cue.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
})

describe("Cue.TaggedEnum", () => {
  test("exposes tags and a schema", () => {
    expect([...ReleaseCue.tags]).toEqual(["LabelShown", "Pulsed"])
    expect(ReleaseCue.LabelShown.tag).toBe("LabelShown")
    expect(ReleaseCue.Pulsed.tag).toBe("Pulsed")
    const decoded = Schema.decodeUnknownSync(ReleaseCue.schema)({ _tag: "Pulsed", strength: 2 })
    expect(decoded).toEqual({ _tag: "Pulsed", strength: 2 })
  })

  test("constructs no-arg and payload cues", () => {
    expect(ReleaseCue.LabelShown()).toEqual({ _tag: "LabelShown" })
    expect(ReleaseCue.Pulsed({ strength: 3 })).toEqual({ _tag: "Pulsed", strength: 3 })
  })

  test("rejects invalid payloads with SceneInvalid", () => {
    const loose = ReleaseCue.Pulsed as (payload: unknown) => unknown
    expect(() => loose({ strength: "hard" })).toThrow(SceneInvalid)
    expect(() => loose({})).toThrow(SceneInvalid)
  })

  test("an empty enum declares a scene without cues", () => {
    const none = Cue.TaggedEnum({})
    expect(none.tags).toEqual([])
  })
})

describe("Cue.at", () => {
  test("records frame and cue", () => {
    const cue = ReleaseCue.LabelShown()
    expect(Cue.at(24, cue)).toEqual({ frame: 24, cue })
  })
})

describe("Cue.after", () => {
  test("records trigger tag, delay and factory", () => {
    const rule = Cue.after(ReleaseCue.LabelShown, 12, () => ReleaseCue.Pulsed({ strength: 1 }))
    expect(rule.triggerTag).toBe("LabelShown")
    expect(rule.delay).toBe(12)
    expect(rule.make(ReleaseCue.LabelShown())).toEqual({ _tag: "Pulsed", strength: 1 })
  })

  test("passes the trigger value to the factory", () => {
    const rule = Cue.after(ReleaseCue.Pulsed, 4, (trigger) => ReleaseCue.Pulsed({ strength: trigger.strength + 1 }))
    expect(rule.make({ _tag: "Pulsed", strength: 1 })).toEqual({ _tag: "Pulsed", strength: 2 })
  })
})
