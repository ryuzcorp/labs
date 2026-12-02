import { Layer, type Effect } from "effect"
import type { Context } from "effect"
import type { Schema } from "effect"
import { pipeArguments } from "effect/Pipeable"
import type { Pipeable } from "effect/Pipeable"
import { SceneInvalid } from "../errors.ts"
import type { CueRule, ScheduledCue } from "../cue.ts"
import type { Track } from "../track.ts"
import type { AnyPrepareService } from "../prepare.ts"
import type { SimulationSpec } from "../simulation.ts"
import { Video } from "../video.ts"
import type {
  AnyScene,
  DeriveContext,
  Evolver,
  SceneDefinition,
  ViewContext,
} from "../video.ts"
import type { VNode } from "./vnode.ts"

export interface SceneSize {
  readonly width: number
  readonly height: number
}

export interface CueLike {
  readonly schema: Schema.Codec<unknown>
  readonly tags: ReadonlyArray<string>
}

export type Decoded<S> = S extends Schema.Codec<infer T> ? T : never

export interface PrepareEntry<Props, Svc extends AnyPrepareService = AnyPrepareService> {
  readonly service: Svc
  readonly args: (ctx: { readonly props: Props }) => unknown
}

export type SuccessOf<Svc> = Svc extends { readonly successSchema: infer S } ? Schema.Schema.Type<S> : never

export type ServiceId<Svc> = Svc extends Context.Key<infer Id, infer _Shape> ? Id : never

export type PreparedOf<PREP> = {
  readonly [K in keyof PREP]: PREP[K] extends { readonly service: infer Svc } ? SuccessOf<Svc> : never
}

export type RequirementsOfSpec<PREP> = {
  [K in keyof PREP]: PREP[K] extends { readonly service: infer Svc } ? ServiceId<Svc> : never
}[keyof PREP]

export type CueUnionOf<CUE> = CUE extends { readonly schema: Schema.Codec<infer U> } ? U : never

export type CueTagOf<CUE> = CueUnionOf<CUE> extends { readonly _tag: infer Tag } ? Tag : never

export type EvolveMap<CUE, M, P, PREP> = {
  readonly [Tag in Extract<CueTagOf<CUE>, string>]?: (
    self: Evolver<M, P, PreparedOf<PREP>>,
    cue: Extract<CueUnionOf<CUE>, { readonly _tag: Tag }>,
  ) => M
}

export type TracksValues<T> = { readonly [K in keyof T]: number }

export type SimStateOf<S> = S extends { readonly state: Schema.Codec<infer St> } ? St : unknown

export type SimulationValues<SIMS> = { readonly [K in keyof SIMS]: SimStateOf<SIMS[K]> }

export interface SceneSpec<
  P extends Schema.Codec<unknown>,
  M extends Schema.Codec<unknown>,
  CUE extends CueLike,
  T extends Record<string, Track>,
  PREP = {},
> {
  readonly name: string
  readonly size: SceneSize
  readonly fps: number
  readonly duration: number
  readonly props: P
  readonly model: M
  readonly cue: CUE
  readonly tracks: T
  readonly prepares?: (PREP & Record<string, PrepareEntry<Decoded<P>>>) | undefined
}

export interface SceneHandlers<P, M, CUE, T, PREP, D, SIMS> {
  readonly init: (ctx: { readonly props: P; readonly prepared: PreparedOf<PREP> }) => M
  readonly script?:
    | ((ctx: { readonly props: P; readonly prepared: PreparedOf<PREP> }) => ReadonlyArray<ScheduledCue<CueUnionOf<CUE>>>)
    | undefined
  readonly rules?: ReadonlyArray<CueRule> | undefined
  readonly evolve?: EvolveMap<CUE, M, P, PREP> | undefined
  readonly derive?: ((ctx: DeriveContext<P, PreparedOf<PREP>, M, TracksValues<T>>) => D) | undefined
  readonly simulations?: (SIMS & { readonly [K in keyof SIMS]: SimulationSpec<SimStateOf<SIMS[K]>, M, P, PreparedOf<PREP>> }) | undefined
  readonly view: (ctx: ViewContext<P, PreparedOf<PREP>, M, TracksValues<T>, D, SimulationValues<SIMS>>) => VNode | null
}

export type SceneChildCall<Props> = (args: {
  readonly from: number
  readonly duration?: number | undefined
  readonly props: Props
  readonly key?: string | number | undefined
}) => VNode | null

export type SceneCall<Props, PREP> = keyof PREP extends never ? SceneChildCall<Props> : (props: never) => null

export type SceneObject<P, M, CUE, T, PREP, D, SIMS, R> = SceneCall<P, PREP> & {
  readonly "~areia": SceneDefinition
  readonly "~props"?: P | undefined
  readonly "~model"?: M | undefined
  readonly "~cue"?: CUE | undefined
  readonly "~tracks"?: T | undefined
  readonly "~prepares"?: PREP | undefined
  readonly "~derived"?: D | undefined
  readonly "~simulations"?: SIMS | undefined
  readonly "~requirements"?: R | undefined
  readonly name: string
  readonly size: SceneSize
  readonly fps: number
  readonly duration: number
  readonly pipe: Pipeable["pipe"]
}

export interface SceneBuilder<
  P extends Schema.Codec<unknown>,
  M extends Schema.Codec<unknown>,
  CUE extends CueLike,
  T extends Record<string, Track>,
  PREP = {},
> {
  make<D, SIMS extends Record<string, unknown> = Record<string, never>>(
    handlers: SceneHandlers<Decoded<P>, Decoded<M>, CUE, T, PREP, D, SIMS>,
  ): SceneObject<Decoded<P>, Decoded<M>, CUE, T, PREP, D, SIMS, RequirementsOfSpec<PREP>>
}

interface ErasedSpec {
  readonly name: string
  readonly size: SceneSize
  readonly fps: number
  readonly duration: number
  readonly props: Schema.Codec<unknown>
  readonly model: Schema.Codec<unknown>
  readonly cue: CueLike
  readonly tracks: Record<string, Track>
  readonly prepares?:
    | Record<
      string,
      {
        readonly service: AnyPrepareService &
          Effect.Effect<(args: never) => Effect.Effect<unknown, unknown, never>, never, unknown>
        readonly args: (ctx: { readonly props: unknown }) => unknown
      }
    >
    | undefined
}

interface ErasedHandlers {
  readonly init: (ctx: { readonly props: unknown; readonly prepared: Record<string, unknown> }) => unknown
  readonly script?:
    | ((ctx: { readonly props: unknown; readonly prepared: Record<string, unknown> }) => ReadonlyArray<ScheduledCue>)
    | undefined
  readonly rules?: ReadonlyArray<CueRule> | undefined
  readonly evolve?: Record<string, (self: Evolver, cue: unknown) => unknown> | undefined
  readonly derive?: ((ctx: DeriveContext) => unknown) | undefined
  readonly simulations?: Record<string, SimulationSpec> | undefined
  readonly view: (ctx: ViewContext) => unknown
}

const buildDefinition = (spec: ErasedSpec, handlers: ErasedHandlers): SceneDefinition => {
  if (typeof spec.name !== "string" || spec.name.length === 0) {
    throw new SceneInvalid({ message: "scene name must be a non-empty string" })
  }
  if (!Number.isSafeInteger(spec.size.width) || spec.size.width <= 0 || spec.size.width % 2 !== 0) {
    throw new SceneInvalid({ message: `scene width must be a positive even safe integer, got ${String(spec.size.width)}` })
  }
  if (!Number.isSafeInteger(spec.size.height) || spec.size.height <= 0 || spec.size.height % 2 !== 0) {
    throw new SceneInvalid({ message: `scene height must be a positive even safe integer, got ${String(spec.size.height)}` })
  }
  if (!Number.isSafeInteger(spec.fps) || spec.fps <= 0) {
    throw new SceneInvalid({ message: `scene fps must be a positive safe integer, got ${String(spec.fps)}` })
  }
  if (!Number.isSafeInteger(spec.duration) || spec.duration <= 0) {
    throw new SceneInvalid({ message: `scene duration must be a positive safe integer, got ${String(spec.duration)}` })
  }
  for (const [name, track] of Object.entries(spec.tracks)) {
    if (typeof track.sample !== "function" || typeof track.inspect !== "function") {
      throw new SceneInvalid({ message: `track "${name}" must be built with Track.keyframes` })
    }
  }
  for (const rule of handlers.rules ?? []) {
    if (!Number.isSafeInteger(rule.delay) || rule.delay <= 0) {
      throw new SceneInvalid({ message: `rule delays must be positive safe integers, got ${String(rule.delay)}` })
    }
  }
  const tags = new Set(spec.cue.tags)
  for (const key of Object.keys(handlers.evolve ?? {})) {
    if (!tags.has(key)) {
      throw new SceneInvalid({ message: `evolve has no cue named "${key}"` })
    }
  }
  for (const [name, sim] of Object.entries(handlers.simulations ?? {})) {
    if (sim.checkpointEvery !== undefined && (!Number.isSafeInteger(sim.checkpointEvery) || sim.checkpointEvery <= 0)) {
      throw new SceneInvalid({ message: `simulation "${name}" checkpointEvery must be a positive safe integer` })
    }
  }
  return {
    name: spec.name,
    width: spec.size.width,
    height: spec.size.height,
    fps: spec.fps,
    duration: spec.duration,
    props: spec.props,
    model: spec.model,
    cue: { schema: spec.cue.schema, tags: [...spec.cue.tags] },
    tracks: spec.tracks,
    prepares: spec.prepares ?? {},
    init: handlers.init,
    script: handlers.script ?? (() => []),
    rules: handlers.rules ?? [],
    evolve: handlers.evolve ?? {},
    derive: handlers.derive ?? (() => ({})),
    simulations: handlers.simulations ?? {},
    view: handlers.view,
    layer: undefined,
  }
}

const buildSceneObject = (
  definition: SceneDefinition,
  meta: { readonly name: string; readonly size: SceneSize; readonly fps: number; readonly duration: number },
): SceneObject<unknown, unknown, CueLike, Record<string, Track>, Record<string, never>, unknown, Record<string, never>, never> => {
  const callable = (args: { readonly from: number; readonly duration?: number | undefined; readonly props: unknown }): unknown =>
    Video.renderChild(object as AnyScene, { from: args.from, duration: args.duration, props: args.props })
  const object = Object.assign(callable, {
    "~areia": definition,
    size: meta.size,
    fps: meta.fps,
    duration: meta.duration,
    pipe: function (this: unknown) {
      return pipeArguments(this, arguments)
    } as unknown as Pipeable["pipe"],
  })
  // `name` collides with the read-only Function.name, so define it explicitly.
  Object.defineProperty(object, "name", { value: meta.name, enumerable: true, configurable: true })
  return object as unknown as SceneObject<unknown, unknown, CueLike, Record<string, Track>, Record<string, never>, unknown, Record<string, never>, never>
}
export const define = <
  P extends Schema.Codec<unknown>,
  M extends Schema.Codec<unknown>,
  CUE extends CueLike,
  T extends Record<string, Track>,
  PREP = {},
>(
  spec: SceneSpec<P, M, CUE, T, PREP>,
): SceneBuilder<P, M, CUE, T, PREP> => ({
  make: <D, SIMS extends Record<string, unknown> = Record<string, never>>(
    handlers: SceneHandlers<Decoded<P>, Decoded<M>, CUE, T, PREP, D, SIMS>,
  ) => {
    const definition = buildDefinition(spec as unknown as ErasedSpec, handlers as unknown as ErasedHandlers)
    return buildSceneObject(definition, spec) as unknown as SceneObject<
      Decoded<P>,
      Decoded<M>,
      CUE,
      T,
      PREP,
      D,
      SIMS,
      RequirementsOfSpec<PREP>
    >
  },
})

export const provide = <R2, RIn>(layer: Layer.Layer<R2, never, RIn>) =>
<R, P, M, CUE, T, PREP, D, SIMS>(
  scene: SceneObject<P, M, CUE, T, PREP, D, SIMS, R>,
): SceneObject<P, M, CUE, T, PREP, D, SIMS, Exclude<R, R2> | RIn> => {
  const def = scene["~areia"]
  const merged = def.layer === undefined ? layer : Layer.merge(def.layer, layer)
  const next: SceneDefinition = { ...def, layer: merged as unknown as Layer.Layer<unknown, never, never> }
  return buildSceneObject(next, scene) as unknown as SceneObject<P, M, CUE, T, PREP, D, SIMS, Exclude<R, R2> | RIn>
}

export const Scene = { define, provide }
