import { describe, expect, test } from "bun:test"
import { Context, Effect, Layer, Schema } from "effect"
import { Marker, Video } from "../src/index.ts"
import { Prepare } from "../src/index.ts"
import { Timeline } from "../src/dom/index.ts"
import { jsx } from "../src/dom/jsx-runtime.ts"
import { PreparationFailed } from "../src/errors.ts"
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
    readonly lookup: (id: string) => Effect.Effect<{ readonly product: string; readonly headline: string }, ReleaseNotFound>
  }
>()("areia/test/ReleaseCatalog") {}

const catalogLive = (product: string, headline: string) =>
  Layer.succeed(ReleaseCatalog, {
    lookup: (id: string) =>
      id === "areia-1"
        ? Effect.succeed({ product, headline })
        : Effect.fail(new ReleaseNotFound(id)),
  })

export class ReleaseLookup extends Prepare.Service<ReleaseLookup>()("ReleaseLookup", {
  args: { releaseId: Schema.String },
  success: Schema.Struct({ product: Schema.String, headline: Schema.String }),
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const catalog = yield* ReleaseCatalog
      return ({ releaseId }: { readonly releaseId: string }) => catalog.lookup(releaseId)
    }),
  )
}

const PageMarker = Marker.TaggedEnum({ Shown: {} })

const Page = Timeline.define({
  name: "ReleasePage",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 60,
  params: Schema.Struct({ releaseId: Schema.String }),
  state: Schema.Struct({ seen: Schema.Boolean }),
  markers: PageMarker,
  prepares: { release: { service: ReleaseLookup, args: ({ params }) => ({ releaseId: params.releaseId }) } },
}).make({
  init: () => ({ seen: false }),
  view: ({ prepared }) => jsx("h1", { children: prepared.release.headline }),
})

const provided = Page.pipe(Timeline.provide(ReleaseLookup.layer.pipe(Layer.provide(catalogLive("Areia", "Ships today")))))

describe("Prepare catalog scenario", () => {
  test("prepared data appears in the view context", async () => {
    const snapshot = await Effect.runPromise(Video.prepare(provided, { releaseId: "areia-1" }))
    expect(snapshot.prepared).toEqual({ release: { product: "Areia", headline: "Ships today" } })
    expect(snapshot.encoded.prepared).toEqual({ release: { product: "Areia", headline: "Ships today" } })
    const rendered = Video.render(snapshot, 0)
    if (rendered instanceof Error) throw rendered
    expect(rendered.node).toEqual(jsx("h1", { children: "Ships today" }))
  })

  test("missing release fails with PreparationFailed naming the lookup", async () => {
    let error: unknown
    try {
      await Effect.runPromise(Video.prepare(provided, { releaseId: "missing" }))
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(PreparationFailed)
    expect((error as PreparationFailed).message).toContain("release")
  })

  test("encoded prepared round-trips through restore without the service", async () => {
    const snapshot = await Effect.runPromise(Video.prepare(provided, { releaseId: "areia-1" }))
    const restored = await Effect.runPromise(Video.restore(provided, snapshot.encoded))
    expect(restored.prepared).toEqual({ release: { product: "Areia", headline: "Ships today" } })
    expect(Video.checksums(restored)).toEqual(Video.checksums(snapshot))
    const rendered = Video.render(restored, 0)
    if (rendered instanceof Error) throw rendered
    expect(rendered.node).toEqual(jsx("h1", { children: "Ships today" }))
  })

  test("unprovided timeline keeps the lookup requirement", async () => {
    const snapshot = await Effect.runPromise(
      Video.prepare(Page, { releaseId: "areia-1" }).pipe(
        Effect.provide(ReleaseLookup.layer.pipe(Layer.provide(catalogLive("Other", "Changed")))),
      ),
    )
    expect(snapshot.prepared).toEqual({ release: { product: "Other", headline: "Changed" } })
  })
})
