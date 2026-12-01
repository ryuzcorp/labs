import { describe, expect, test } from "bun:test"
import { Context, Effect, Layer, Schema } from "effect"
import { Composition } from "../src/composition.ts"
import { Track } from "../src/track.ts"

class ReleaseNotFound {
  readonly _tag = "ReleaseNotFound"
  readonly id: string
  constructor(id: string) {
    this.id = id
  }
}

class ReleaseCatalog extends Context.Service<
  ReleaseCatalog,
  {
    readonly lookup: (
      id: string,
    ) => Effect.Effect<{ readonly product: string; readonly headline: string }, ReleaseNotFound>
  }
>()("areia/test/ReleaseCatalog") {}

const catalogLayer = (product: string, headline: string) =>
  Layer.succeed(ReleaseCatalog, {
    lookup: (id: string) =>
      id === "areia-1"
        ? Effect.succeed({ product, headline })
        : Effect.fail(new ReleaseNotFound(id)),
  })

const trailer = Composition.make("trailer", {
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 60,
  props: Schema.Struct({ releaseId: Schema.String }),
  input: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  prepare: (props) => Effect.flatMap(ReleaseCatalog, (catalog) => catalog.lookup(props.releaseId)),
  tracks: {
    entrance: Track.keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "outCubic" }]),
  },
  sample: ({ input, tracks }) => ({
    title: `${input.product} — ${input.headline}`,
    opacity: tracks.entrance,
  }),
})

describe("catalog-backed preparation", () => {
  test("restore replays the saved input without the catalog", async () => {
    const prepared = await Effect.runPromise(
      Composition.prepare(trailer, { releaseId: "areia-1" }).pipe(
        Effect.provide(catalogLayer("Areia", "Ships today")),
      ),
    )
    const encodedInput = prepared.encodedInput
    const restored = await Effect.runPromise(
      Composition.restore(trailer, encodedInput),
    )
    expect(restored.input).toEqual({ product: "Areia", headline: "Ships today" })
    const sample = Composition.sampleAt(restored, 9)
    if (sample._tag !== "Success") throw new Error("expected success sample")
    expect(sample.value.title).toBe("Areia — Ships today")
    expect(sample.value.opacity).toBe(0.875)
    const withOtherCatalog = await Effect.runPromise(
      Composition.restore(trailer, encodedInput).pipe(Effect.provide(catalogLayer("Other", "Changed"))),
    )
    expect(withOtherCatalog.input).toEqual({ product: "Areia", headline: "Ships today" })
  })
})
