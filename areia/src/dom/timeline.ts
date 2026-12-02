import { Layer, type Effect } from "effect"
import type { Context } from "effect"
import type { Schema } from "effect"
import { pipeArguments } from "effect/Pipeable"
import type { Pipeable } from "effect/Pipeable"
import { TimelineInvalid } from "../errors.ts"
import type { MarkerRule, PlacedMarker } from "../marker.ts"
import type { Keyframe, KeyframeCurve } from "../keyframes.ts"
import { curve } from "../keyframes.ts"
import type { AnyPrepareService } from "../prepare.ts"
import type { GeneratorSpec } from "../generator.ts"
import { Video } from "../video.ts"
import type {
  AnyTimeline,
  DeriveContext,
  Evolver,
  TimelineDefinition,
  ViewContext,
} from "../video.ts"
import type { VNode } from "./vnode.ts"

export interface TimelineResolution {
  readonly width: number
  readonly height: number
}

export interface MarkerLike {
  readonly schema: Schema.Codec<unknown>
  readonly tags: ReadonlyArray<string>
}

export type Decoded<S> = S extends Schema.Codec<infer T> ? T : never

export interface PrepareEntry<Params, Svc extends AnyPrepareService = AnyPrepareService> {
  readonly service: Svc
  readonly args: (ctx: { readonly params: Params }) => unknown
}

export type SuccessOf<Svc> = Svc extends { readonly successSchema: infer S } ? Schema.Schema.Type<S> : never

export type ServiceId<Svc> = Svc extends Context.Key<infer Id, infer _Shape> ? Id : never

export type PreparedOf<PREP> = {
  readonly [K in keyof PREP]: PREP[K] extends { readonly service: infer Svc } ? SuccessOf<Svc> : never
}

export type RequirementsOfSpec<PREP> = {
  [K in keyof PREP]: PREP[K] extends { readonly service: infer Svc } ? ServiceId<Svc> : never
}[keyof PREP]

export type MarkerUnionOf<M> = M extends { readonly schema: Schema.Codec<infer U> } ? U : never

export type MarkerTagOf<M> = MarkerUnionOf<M> extends { readonly _tag: infer Tag } ? Tag : never

export type EvolveMap<M, S, P, PREP> = {
  readonly [Tag in Extract<MarkerTagOf<M>, string>]?: (
    self: Evolver<S, P, PreparedOf<PREP>>,
    marker: Extract<MarkerUnionOf<M>, { readonly _tag: Tag }>,
  ) => S
}

export type KeyframesValues<KF> = { readonly [K in keyof KF]: number }

export type GeneratorStateOf<G> = G extends { readonly state: Schema.Codec<infer St> } ? St : unknown

export type GeneratorValues<GEN> = { readonly [K in keyof GEN]: GeneratorStateOf<GEN[K]> }

export interface TimelineSpec<
  P extends Schema.Codec<unknown>,
  S extends Schema.Codec<unknown>,
  M extends MarkerLike,
  KF extends Record<string, readonly Keyframe[]>,
  PREP = {},
> {
  readonly name: string
  readonly resolution: TimelineResolution
  readonly frameRate: number
  readonly duration: number
  readonly params: P
  readonly state: S
  readonly markers: M
  readonly keyframes?: (KF & Record<string, readonly Keyframe[]>) | undefined
  readonly prepares?: (PREP & Record<string, PrepareEntry<Decoded<P>>>) | undefined
}

export interface TimelineHandlers<P, S, M, KF, PREP, D, GEN> {
  readonly init: (ctx: { readonly params: P; readonly prepared: PreparedOf<PREP> }) => S
  readonly markers?:
    | ((ctx: { readonly params: P; readonly prepared: PreparedOf<PREP> }) => ReadonlyArray<PlacedMarker<MarkerUnionOf<M>>>)
    | undefined
  readonly rules?: ReadonlyArray<MarkerRule> | undefined
  readonly evolve?: EvolveMap<M, S, P, PREP> | undefined
  readonly derive?: ((ctx: DeriveContext<P, PreparedOf<PREP>, S, KeyframesValues<KF>>) => D) | undefined
  readonly generators?: (GEN & { readonly [K in keyof GEN]: GeneratorSpec<GeneratorStateOf<GEN[K]>, S, P, PreparedOf<PREP>> }) | undefined
  readonly view: (ctx: ViewContext<P, PreparedOf<PREP>, S, KeyframesValues<KF>, D, GeneratorValues<GEN>>) => VNode | null
}

export type TimelineChildCall<Params> = (args: {
  readonly start: number
  readonly duration?: number | undefined
  readonly params: Params
  readonly key?: string | number | undefined
}) => VNode | null

export type TimelineCall<Params, PREP> = keyof PREP extends never ? TimelineChildCall<Params> : (params: never) => null

export type TimelineObject<P, S, M, KF, PREP, D, GEN, R> = TimelineCall<P, PREP> & {
  readonly "~areia": TimelineDefinition
  readonly "~params"?: P | undefined
  readonly "~state"?: S | undefined
  readonly "~markers"?: M | undefined
  readonly "~keyframes"?: KF | undefined
  readonly "~prepares"?: PREP | undefined
  readonly "~derived"?: D | undefined
  readonly "~generators"?: GEN | undefined
  readonly "~requirements"?: R | undefined
  readonly name: string
  readonly resolution: TimelineResolution
  readonly frameRate: number
  readonly duration: number
  readonly pipe: Pipeable["pipe"]
}

export interface TimelineBuilder<
  P extends Schema.Codec<unknown>,
  S extends Schema.Codec<unknown>,
  M extends MarkerLike,
  KF extends Record<string, readonly Keyframe[]>,
  PREP = {},
> {
  make<D, GEN extends Record<string, unknown> = Record<string, never>>(
    handlers: TimelineHandlers<Decoded<P>, Decoded<S>, M, KF, PREP, D, GEN>,
  ): TimelineObject<Decoded<P>, Decoded<S>, M, KF, PREP, D, GEN, RequirementsOfSpec<PREP>>
}

interface ErasedSpec {
  readonly name: string
  readonly resolution: TimelineResolution
  readonly frameRate: number
  readonly duration: number
  readonly params: Schema.Codec<unknown>
  readonly state: Schema.Codec<unknown>
  readonly markers: MarkerLike
  readonly keyframes: Record<string, readonly Keyframe[]> | undefined
  readonly prepares?:
    | Record<
      string,
      {
        readonly service: AnyPrepareService &
          Effect.Effect<(args: never) => Effect.Effect<unknown, unknown, never>, never, unknown>
        readonly args: (ctx: { readonly params: unknown }) => unknown
      }
    >
    | undefined
}

interface ErasedHandlers {
  readonly init: (ctx: { readonly params: unknown; readonly prepared: Record<string, unknown> }) => unknown
  readonly markers?:
    | ((ctx: { readonly params: unknown; readonly prepared: Record<string, unknown> }) => ReadonlyArray<PlacedMarker>)
    | undefined
  readonly rules?: ReadonlyArray<MarkerRule> | undefined
  readonly evolve?: Record<string, (self: Evolver, marker: unknown) => unknown> | undefined
  readonly derive?: ((ctx: DeriveContext) => unknown) | undefined
  readonly generators?: Record<string, GeneratorSpec> | undefined
  readonly view: (ctx: ViewContext) => unknown
}

const buildDefinition = (spec: ErasedSpec, handlers: ErasedHandlers): TimelineDefinition => {
  if (typeof spec.name !== "string" || spec.name.length === 0) {
    throw new TimelineInvalid({ message: "timeline name must be a non-empty string" })
  }
  if (!Number.isSafeInteger(spec.resolution.width) || spec.resolution.width <= 0 || spec.resolution.width % 2 !== 0) {
    throw new TimelineInvalid({ message: `timeline width must be a positive even safe integer, got ${String(spec.resolution.width)}` })
  }
  if (!Number.isSafeInteger(spec.resolution.height) || spec.resolution.height <= 0 || spec.resolution.height % 2 !== 0) {
    throw new TimelineInvalid({ message: `timeline height must be a positive even safe integer, got ${String(spec.resolution.height)}` })
  }
  if (!Number.isSafeInteger(spec.frameRate) || spec.frameRate <= 0) {
    throw new TimelineInvalid({ message: `timeline frameRate must be a positive safe integer, got ${String(spec.frameRate)}` })
  }
  if (!Number.isSafeInteger(spec.duration) || spec.duration <= 0) {
    throw new TimelineInvalid({ message: `timeline duration must be a positive safe integer, got ${String(spec.duration)}` })
  }
  const keyframes: Record<string, KeyframeCurve> = {}
  for (const [name, frames] of Object.entries(spec.keyframes ?? {})) {
    keyframes[name] = curve(frames)
  }
  for (const rule of handlers.rules ?? []) {
    if (!Number.isSafeInteger(rule.delay) || rule.delay <= 0) {
      throw new TimelineInvalid({ message: `rule delays must be positive safe integers, got ${String(rule.delay)}` })
    }
  }
  const tags = new Set(spec.markers.tags)
  for (const key of Object.keys(handlers.evolve ?? {})) {
    if (!tags.has(key)) {
      throw new TimelineInvalid({ message: `evolve has no marker named "${key}"` })
    }
  }
  for (const [name, gen] of Object.entries(handlers.generators ?? {})) {
    if (gen.checkpointEvery !== undefined && (!Number.isSafeInteger(gen.checkpointEvery) || gen.checkpointEvery <= 0)) {
      throw new TimelineInvalid({ message: `generator "${name}" checkpointEvery must be a positive safe integer` })
    }
  }
  return {
    name: spec.name,
    width: spec.resolution.width,
    height: spec.resolution.height,
    frameRate: spec.frameRate,
    duration: spec.duration,
    params: spec.params,
    state: spec.state,
    markers: { schema: spec.markers.schema, tags: [...spec.markers.tags] },
    keyframes,
    prepares: spec.prepares ?? {},
    init: handlers.init,
    placeMarkers: handlers.markers ?? (() => []),
    rules: handlers.rules ?? [],
    evolve: handlers.evolve ?? {},
    derive: handlers.derive ?? (() => ({})),
    generators: handlers.generators ?? {},
    view: handlers.view,
    layer: undefined,
  }
}

const buildTimelineObject = (
  definition: TimelineDefinition,
  meta: { readonly name: string; readonly resolution: TimelineResolution; readonly frameRate: number; readonly duration: number },
): TimelineObject<unknown, unknown, MarkerLike, Record<string, readonly Keyframe[]>, Record<string, never>, unknown, Record<string, never>, never> => {
  const callable = (args: { readonly start: number; readonly duration?: number | undefined; readonly params: unknown }): unknown =>
    Video.renderClip(object as AnyTimeline, { start: args.start, duration: args.duration, params: args.params })
  const object = Object.assign(callable, {
    "~areia": definition,
    resolution: meta.resolution,
    frameRate: meta.frameRate,
    duration: meta.duration,
    pipe: function (this: unknown) {
      return pipeArguments(this, arguments)
    } as unknown as Pipeable["pipe"],
  })
  // `name` collides with the read-only Function.name, so define it explicitly.
  Object.defineProperty(object, "name", { value: meta.name, enumerable: true, configurable: true })
  return object as unknown as TimelineObject<unknown, unknown, MarkerLike, Record<string, readonly Keyframe[]>, Record<string, never>, unknown, Record<string, never>, never>
}
export const define = <
  P extends Schema.Codec<unknown>,
  S extends Schema.Codec<unknown>,
  M extends MarkerLike,
  const KF extends Record<string, readonly Keyframe[]> = Record<string, never>,
  PREP = {},
>(
  spec: TimelineSpec<P, S, M, KF, PREP>,
): TimelineBuilder<P, S, M, KF, PREP> => {
  // Keyframes are plain data, so fail fast here rather than at make().
  for (const frames of Object.values(spec.keyframes ?? {})) {
    curve(frames)
  }
  return {
  make: <D, GEN extends Record<string, unknown> = Record<string, never>>(
    handlers: TimelineHandlers<Decoded<P>, Decoded<S>, M, KF, PREP, D, GEN>,
  ) => {
    const definition = buildDefinition(spec as unknown as ErasedSpec, handlers as unknown as ErasedHandlers)
    return buildTimelineObject(definition, spec) as unknown as TimelineObject<
      Decoded<P>,
      Decoded<S>,
      M,
      KF,
      PREP,
      D,
      GEN,
      RequirementsOfSpec<PREP>
    >
  },
  }
}

export const provide = <R2, RIn>(layer: Layer.Layer<R2, never, RIn>) =>
<R, P, S, M, KF, PREP, D, GEN>(
  timeline: TimelineObject<P, S, M, KF, PREP, D, GEN, R>,
): TimelineObject<P, S, M, KF, PREP, D, GEN, Exclude<R, R2> | RIn> => {
  const def = timeline["~areia"]
  const merged = def.layer === undefined ? layer : Layer.merge(def.layer, layer)
  const next: TimelineDefinition = { ...def, layer: merged as unknown as Layer.Layer<unknown, never, never> }
  return buildTimelineObject(next, timeline) as unknown as TimelineObject<P, S, M, KF, PREP, D, GEN, Exclude<R, R2> | RIn>
}

export const Timeline = { define, provide }
