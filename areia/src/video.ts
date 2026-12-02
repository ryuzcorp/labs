import { Effect, Schema } from "effect"
import type { Layer } from "effect"
import {
  CueOutOfRange,
  FrameOutOfRange,
  InputInvalid,
  PreparationFailed,
  PropsInvalid,
  SceneInvalid,
} from "./errors.ts"
import type { CueRule, ScheduledCue } from "./cue.ts"
import type { Track, TrackInspection } from "./track.ts"
import type { AnyPrepareService } from "./prepare.ts"
import type { RngCheckpoint, SimulationSpec, StatefulRng } from "./simulation.ts"
import { createRng } from "./simulation.ts"

export type Json =
  | string
  | number
  | boolean
  | null
  | { readonly [key: string]: Json }
  | ReadonlyArray<Json>

export type EvolvePatch<Model> = {
  readonly [K in keyof Model]?: Model[K] | ((prev: Model[K]) => Model[K])
}

export interface Evolver<Model = unknown, Props = unknown, Prepared = Record<string, unknown>> {
  readonly model: Model
  readonly frame: number
  readonly props: Props
  readonly prepared: Prepared
  readonly evolve: (patch: EvolvePatch<Model>) => Model
}

export interface DeriveContext<
  Props = unknown,
  Prepared = Record<string, unknown>,
  Model = unknown,
  Tracks extends Record<string, number> = Record<string, number>,
> {
  readonly props: Props
  readonly prepared: Prepared
  readonly model: Model
  readonly tracks: Tracks
  readonly frame: number
}

export interface ViewContext<
  Props = unknown,
  Prepared = Record<string, unknown>,
  Model = unknown,
  Tracks extends Record<string, number> = Record<string, number>,
  Derived = unknown,
  Simulations = Record<string, unknown>,
> extends DeriveContext<Props, Prepared, Model, Tracks> {
  readonly derived: Derived
  readonly simulations: Simulations
}

export interface AnyScene {
  readonly "~areia": SceneDefinition
}

/** Runtime check for a value produced by `Scene.define(...).make(...)` (a callable object). */
export const isScene = (value: unknown): value is AnyScene => {
  if (typeof value !== "function" && (typeof value !== "object" || value === null)) return false
  if (!("~areia" in value)) return false
  const def = value["~areia"]
  return (
    typeof def === "object" &&
    def !== null &&
    "name" in def &&
    typeof def.name === "string" &&
    "duration" in def &&
    typeof def.duration === "number" &&
    "view" in def &&
    typeof def.view === "function"
  )
}

export interface SceneDefinition {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly duration: number
  readonly props: Schema.Codec<unknown>
  readonly model: Schema.Codec<unknown>
  readonly cue: { readonly schema: Schema.Codec<unknown>; readonly tags: ReadonlyArray<string> }
  readonly tracks: Readonly<Record<string, Track>>
  readonly prepares: Readonly<
    Record<
      string,
      {
        readonly service: AnyPrepareService &
          Effect.Effect<(args: never) => Effect.Effect<unknown, unknown, never>, never, unknown>
        readonly args: (ctx: { readonly props: unknown }) => unknown
      }
    >
  >
  readonly init: (ctx: { readonly props: unknown; readonly prepared: Record<string, unknown> }) => unknown
  readonly script: (ctx: { readonly props: unknown; readonly prepared: Record<string, unknown> }) => ReadonlyArray<ScheduledCue>
  readonly rules: ReadonlyArray<CueRule>
  readonly evolve: Readonly<Record<string, (self: Evolver, cue: unknown) => unknown>>
  readonly derive: (ctx: DeriveContext) => unknown
  readonly simulations: Readonly<Record<string, SimulationSpec>>
  readonly view: (ctx: ViewContext) => unknown
  readonly layer: Layer.Layer<unknown, never, never> | undefined
}

export type RequirementsOf<S> = "~requirements" extends keyof S
  ? S extends { readonly "~requirements"?: infer R } ? Exclude<R, undefined>
  : never
  : never

export interface Snapshot<Scene = AnyScene> {
  readonly scene: Scene
  readonly props: unknown
  readonly prepared: Record<string, unknown>
  readonly encoded: { readonly props: Json; readonly prepared: Record<string, Json> }
  readonly timeline: ReadonlyArray<TimelineCue>
}

export interface TimelineCue {
  readonly frame: number
  readonly cue: { readonly _tag: string }
  readonly source: "script" | "rule"
}

export interface FrameState {
  readonly frame: number
  readonly time: number
  readonly cues: ReadonlyArray<{ readonly _tag: string }>
  readonly model: unknown
  readonly tracks: Record<string, number>
  readonly derived: unknown
  readonly simulations: Record<string, unknown>
  readonly hash: string
}

export interface ChildTrace {
  readonly name: string
  readonly from: number
  readonly localFrame: number
  readonly cues: ReadonlyArray<string>
  readonly model: unknown
  readonly children: ReadonlyArray<ChildTrace>
}

export interface Inspection extends FrameState {
  readonly trackDetails: Record<string, TrackInspection>
  readonly timeline: ReadonlyArray<TimelineCue & { readonly fired: boolean }>
  readonly children: ReadonlyArray<ChildTrace>
}

export interface RenderResult {
  readonly node: unknown
  readonly state: FrameState
  readonly children: ReadonlyArray<ChildTrace>
}

export interface RenderChildOptions<Props = unknown> {
  readonly from: number
  readonly duration?: number | undefined
  readonly props: Props
}

const messageOf = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.length > 0) return error.message
  if (typeof error === "object" && error !== null && "_tag" in error && typeof error._tag === "string") {
    try {
      return `${error._tag} ${JSON.stringify(error)}`
    } catch {
      return error._tag
    }
  }
  try {
    const text = String(error)
    return text.length > 0 ? text : fallback
  } catch {
    return fallback
  }
}

const toJsonValue = (schema: Schema.Codec<unknown>, value: unknown): Json => {
  const codec = Schema.toCodecJson(schema)
  const encoded = Schema.encodeSync(codec)(value)
  return JSON.parse(JSON.stringify(encoded)) as Json
}

const fromJsonValue = (schema: Schema.Codec<unknown>, json: unknown): unknown => {
  const codec = Schema.toCodecJson(schema)
  return Schema.decodeUnknownSync(codec)(json)
}

const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (typeof value === "object" && value !== null) {
    const record: Record<string, unknown> = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      const entry = record[key]
      if (entry !== undefined) out[key] = canonicalize(entry)
    }
    return out
  }
  return value
}

const mixHash = (text: string): readonly [number, number] => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return [h1 >>> 0, h2 >>> 0]
}

/**
 * Numbers are rounded to 12 significant digits before hashing: Node/Bun and Chromium run
 * different JS engines whose `Math.pow`/`Math.sin` can differ in the last bit, and such
 * differences are not state changes. Anything coarser still changes the hash.
 */
const roundForHash = (_key: string, value: unknown): unknown =>
  typeof value === "number" && Number.isFinite(value) ? Number(value.toPrecision(12)) : value

export const hash = (value: unknown): string => {
  const text = JSON.stringify(canonicalize(value), roundForHash) ?? "null"
  const [h1, h2] = mixHash(text)
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0")
}

interface CompiledEntry {
  readonly frame: number
  readonly cue: unknown
  readonly source: "script" | "rule"
  readonly order: number
}

const tagOf = (cue: unknown): string => {
  if (typeof cue !== "object" || cue === null || !("_tag" in cue) || typeof cue._tag !== "string") {
    throw new SceneInvalid({ message: "cue values must be objects with a string _tag" })
  }
  return cue._tag
}

const compileTimeline = (
  def: SceneDefinition,
  props: unknown,
  prepared: Record<string, unknown>,
): TimelineCue[] => {
  let script: ReadonlyArray<ScheduledCue>
  try {
    script = def.script({ props, prepared })
  } catch (error) {
    throw new SceneInvalid({ message: `script failed: ${messageOf(error, "unknown error")}` })
  }
  const isCue = Schema.is(def.cue.schema)
  const entries: CompiledEntry[] = []
  let order = 0
  for (const item of script) {
    const frame = item.frame
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
      throw new CueOutOfRange({
        message: `script cue for frame ${String(frame)} is outside [0, ${def.duration})`,
        frame: typeof frame === "number" ? frame : Number.NaN,
      })
    }
    if (!isCue(item.cue)) {
      throw new SceneInvalid({ message: `script cue at frame ${frame} failed validation` })
    }
    entries.push({ frame, cue: item.cue, source: "script", order: order++ })
  }
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const tag = tagOf(entry.cue)
    for (const rule of def.rules) {
      if (rule.triggerTag !== tag) continue
      const target = entry.frame + rule.delay
      if (target >= def.duration) continue
      let produced: unknown
      try {
        produced = rule.make(entry.cue)
      } catch (error) {
        throw new SceneInvalid({ message: `rule for "${rule.triggerTag}" failed: ${messageOf(error, "unknown error")}` })
      }
      tagOf(produced)
      if (!isCue(produced)) {
        throw new SceneInvalid({ message: `rule for "${rule.triggerTag}" produced an invalid cue` })
      }
      entries.push({ frame: target, cue: produced, source: "rule", order: order++ })
    }
  }
  entries.sort((a, b) => a.frame - b.frame || a.order - b.order)
  return entries.map(({ frame, cue, source }) => ({ frame, cue: cue as { _tag: string }, source }))
}

const applyPatch = (model: unknown, patch: unknown): unknown => {
  if (typeof model !== "object" || model === null) {
    throw new SceneInvalid({ message: "evolve requires an object model" })
  }
  if (typeof patch !== "object" || patch === null) {
    throw new SceneInvalid({ message: "evolve patch must be an object" })
  }
  const current = model as Record<string, unknown>
  const next: Record<string, unknown> = { ...current }
  for (const key of Object.keys(patch)) {
    const change = (patch as Record<string, unknown>)[key]
    next[key] = typeof change === "function" ? (change as (prev: unknown) => unknown)(current[key]) : change
  }
  return next
}

const foldModel = (
  def: SceneDefinition,
  props: unknown,
  prepared: Record<string, unknown>,
  timeline: ReadonlyArray<TimelineCue>,
  upto: number,
): unknown => {
  let model: unknown
  try {
    model = def.init({ props, prepared })
  } catch (error) {
    throw new SceneInvalid({ message: `init failed: ${messageOf(error, "unknown error")}` })
  }
  const isModel = Schema.is(def.model)
  if (!isModel(model)) {
    throw new SceneInvalid({ message: "init returned a model that failed validation" })
  }
  for (const entry of timeline) {
    if (entry.frame > upto) break
    const handler = def.evolve[entry.cue._tag]
    if (handler === undefined) continue
    const cue = entry.cue
    let current = model
    const evolver: Evolver = {
      model,
      frame: entry.frame,
      props,
      prepared,
      evolve: (patch) => {
        current = applyPatch(current, patch)
        return current
      },
    }
    let out: unknown
    try {
      out = handler(evolver, cue)
    } catch (error) {
      throw new SceneInvalid({ message: `evolve for "${entry.cue._tag}" failed: ${messageOf(error, "unknown error")}` })
    }
    model = out === undefined ? current : out
  }
  if (!isModel(model)) {
    throw new SceneInvalid({ message: "evolve produced a model that failed validation" })
  }
  return model
}

interface SimCheckpoint {
  readonly state: unknown
  readonly rng: RngCheckpoint
}

const simCaches = new WeakMap<object, Map<string, Map<number, SimCheckpoint>>>()

const simStateAt = (
  snapshotKey: object,
  def: SceneDefinition,
  simName: string,
  frame: number,
  ctxBase: { readonly props: unknown; readonly prepared: Record<string, unknown>; readonly model: unknown; readonly tracks: Record<string, number> },
): unknown => {
  const spec = def.simulations[simName]!
  const every = spec.checkpointEvery ?? 30
  let perSnapshot = simCaches.get(snapshotKey)
  if (perSnapshot === undefined) {
    perSnapshot = new Map()
    simCaches.set(snapshotKey, perSnapshot)
  }
  let checkpoints = perSnapshot.get(simName)
  if (checkpoints === undefined) {
    checkpoints = new Map()
    perSnapshot.set(simName, checkpoints)
  }
  let state: unknown
  let rng: StatefulRng
  let start: number
  let best = -1
  for (const key of checkpoints.keys()) {
    if (key <= frame && key > best) best = key
  }
  if (best >= 0) {
    const hit = checkpoints.get(best)!
    if (best === frame) return hit.state
    state = hit.state
    rng = createRng(`${def.name}/${simName}/${String(spec.seed)}`)
    rng.load(hit.rng)
    start = best + 1
  } else {
    try {
      state = spec.init({ props: ctxBase.props, prepared: ctxBase.prepared })
    } catch (error) {
      throw new SceneInvalid({ message: `simulation "${simName}" init failed: ${messageOf(error, "unknown error")}` })
    }
    rng = createRng(`${def.name}/${simName}/${String(spec.seed)}`)
    start = 0
  }
  for (let current = start; current <= frame; current++) {
    try {
      state = spec.step(state, {
        frame: current,
        rng,
        props: ctxBase.props,
        prepared: ctxBase.prepared,
        model: ctxBase.model,
        tracks: ctxBase.tracks,
      })
    } catch (error) {
      throw new SceneInvalid({ message: `simulation "${simName}" step failed at frame ${current}: ${messageOf(error, "unknown error")}` })
    }
    if (current % every === 0) {
      checkpoints.set(current, { state, rng: rng.save() })
    }
  }
  return state
}

const frameStateAt = (snapshot: Snapshot, frame: number): FrameState => {
  const def = snapshot.scene["~areia"]
  const fired = snapshot.timeline.filter((entry) => entry.frame === frame).map((entry) => entry.cue)
  const model = foldModel(def, snapshot.props, snapshot.prepared, snapshot.timeline, frame)
  const tracks: Record<string, number> = {}
  for (const key of Object.keys(def.tracks)) {
    tracks[key] = def.tracks[key]!.sample(frame)
  }
  let derived: unknown
  try {
    derived = def.derive({ props: snapshot.props, prepared: snapshot.prepared, model, tracks, frame })
  } catch (error) {
    throw new SceneInvalid({ message: `derive failed at frame ${frame}: ${messageOf(error, "unknown error")}` })
  }
  const simulations: Record<string, unknown> = {}
  for (const simName of Object.keys(def.simulations)) {
    simulations[simName] = simStateAt(snapshot, def, simName, frame, {
      props: snapshot.props,
      prepared: snapshot.prepared,
      model,
      tracks,
    })
  }
  return {
    frame,
    time: frame / def.fps,
    cues: fired,
    model,
    tracks,
    derived,
    simulations,
    hash: hash({ frame, cues: fired, model, tracks, derived, simulations }),
  }
}

interface RenderFrame {
  readonly frame: number
  readonly traces: ChildTrace[]
}

const renderStack: RenderFrame[] = []

const childSnapshots = new WeakMap<SceneDefinition, Map<string, Snapshot>>()

const childSnapshotFor = (child: AnyScene, props: unknown): Snapshot => {
  const def = child["~areia"]
  let byProps = childSnapshots.get(def)
  if (byProps === undefined) {
    byProps = new Map()
    childSnapshots.set(def, byProps)
  }
  const key = JSON.stringify(canonicalize(props)) ?? "null"
  const hit = byProps.get(key)
  if (hit !== undefined) return hit
  if (!Schema.is(def.props)(props)) {
    throw new SceneInvalid({ message: `Invalid props for child scene "${def.name}"` })
  }
  let encodedProps: Json
  try {
    encodedProps = toJsonValue(def.props, props)
  } catch (error) {
    throw new SceneInvalid({ message: `Child scene "${def.name}" props are not JSON-encodable: ${messageOf(error, "unknown error")}` })
  }
  const timeline = compileTimeline(def, props, {})
  foldModel(def, props, {}, timeline, def.duration)
  const snapshot: Snapshot = {
    scene: child,
    props,
    prepared: {},
    encoded: { props: encodedProps, prepared: {} },
    timeline,
  }
  byProps.set(key, snapshot)
  return snapshot
}

export const renderChild = <S extends AnyScene>(scene: S, options: RenderChildOptions): unknown => {
  const top = renderStack[renderStack.length - 1]
  if (top === undefined) {
    throw new SceneInvalid({ message: "renderChild must be called during Video.render" })
  }
  const def = scene["~areia"]
  if (Object.keys(def.prepares).length > 0) {
    throw new SceneInvalid({ message: `Scene "${def.name}" has prepares and cannot be used as a child` })
  }
  const from = options.from
  if (!Number.isSafeInteger(from)) {
    throw new SceneInvalid({ message: `child from must be a safe integer, got ${String(from)}` })
  }
  const requested = options.duration ?? def.duration
  if (!Number.isSafeInteger(requested) || requested <= 0) {
    throw new SceneInvalid({ message: `child duration must be a positive safe integer, got ${String(requested)}` })
  }
  const effective = Math.min(requested, def.duration)
  const local = top.frame - from
  if (local < 0 || local >= effective) return null
  const snapshot = childSnapshotFor(scene, options.props)
  const state = frameStateAt(snapshot, local)
  const nested: RenderFrame = { frame: local, traces: [] }
  renderStack.push(nested)
  let node: unknown
  try {
    node = def.view({
      props: snapshot.props,
      prepared: snapshot.prepared,
      model: state.model,
      tracks: state.tracks,
      derived: state.derived,
      simulations: state.simulations,
      frame: local,
    })
  } finally {
    renderStack.pop()
  }
  top.traces.push({
    name: def.name,
    from,
    localFrame: local,
    cues: state.cues.map((cue) => cue._tag),
    model: state.model,
    children: nested.traces,
  })
  return node
}

export type PrepareError = PropsInvalid | PreparationFailed | CueOutOfRange | SceneInvalid

const prepareCore = (scene: AnyScene, rawProps: unknown): Effect.Effect<Snapshot, PrepareError, unknown> =>
  Effect.gen(function* () {
    const def = scene["~areia"]
    const props = yield* Effect.try({
      try: () => Schema.decodeUnknownSync(def.props)(rawProps),
      catch: (error) => new PropsInvalid({ message: messageOf(error, "props failed validation") }),
    })
    const prepared: Record<string, unknown> = {}
    const encodedPrepared: Record<string, Json> = {}
    for (const key of Object.keys(def.prepares)) {
      const entry = def.prepares[key]!
      const service = entry.service
      const rawArgs = yield* Effect.try({
        try: () => entry.args({ props }),
        catch: (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": ${messageOf(error, "args failed")}` }),
      })
      const args = yield* Effect.try({
        try: () => Schema.decodeUnknownSync(service.argsSchema)(rawArgs),
        catch: (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": invalid args: ${messageOf(error, "unknown error")}` }),
      })
      const fn = yield* service
      const apply = yield* Effect.try({
        try: () => fn(args as never),
        catch: (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": ${messageOf(error, "unknown error")}` }),
      })
      const success = yield* Effect.mapError(
        apply,
        (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": ${messageOf(error, "unknown error")}` }),
      )
      const encoded = yield* Effect.try({
        try: () => toJsonValue(service.successSchema, success),
        catch: (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": success is not JSON-encodable: ${messageOf(error, "unknown error")}` }),
      })
      const roundTripped = yield* Effect.try({
        try: () => fromJsonValue(service.successSchema, encoded),
        catch: (error) => new PreparationFailed({ message: `Preparation failed for lookup "${key}": success JSON round-trip failed: ${messageOf(error, "unknown error")}` }),
      })
      prepared[key] = roundTripped
      encodedPrepared[key] = encoded
    }
    const encodedProps = yield* Effect.try({
      try: () => toJsonValue(def.props, props),
      catch: (error) => new PropsInvalid({ message: `props are not JSON-encodable: ${messageOf(error, "unknown error")}` }),
    })
    const timeline = yield* Effect.try({
      try: () => compileTimeline(def, props, prepared),
      catch: (error) =>
        error instanceof CueOutOfRange || error instanceof SceneInvalid
          ? error
          : new SceneInvalid({ message: messageOf(error, "timeline failed") }),
    })
    yield* Effect.try({
      try: () => foldModel(def, props, prepared, timeline, def.duration),
      catch: (error) =>
        error instanceof SceneInvalid ? error : new SceneInvalid({ message: messageOf(error, "evolve failed") }),
    })
    return { scene, props, prepared, encoded: { props: encodedProps, prepared: encodedPrepared }, timeline }
  })

export const prepare = <S extends AnyScene>(
  scene: S,
  rawProps: unknown,
): Effect.Effect<Snapshot<S>, PrepareError, RequirementsOf<S>> => {
  const def = scene["~areia"]
  const provided = def.layer === undefined
    ? prepareCore(scene, rawProps)
    : Effect.provide(prepareCore(scene, rawProps), def.layer)
  return provided as Effect.Effect<Snapshot<S>, PrepareError, RequirementsOf<S>>
}

export const restore = <S extends AnyScene>(
  scene: S,
  encoded: unknown,
): Effect.Effect<Snapshot<S>, InputInvalid | CueOutOfRange, never> =>
  Effect.try({
    try: () => {
      if (typeof encoded !== "object" || encoded === null) {
        throw new InputInvalid({ message: "encoded snapshot must be an object with props and prepared" })
      }
      const record = encoded as { readonly props?: unknown; readonly prepared?: unknown }
      const def = scene["~areia"]
      let props: unknown
      try {
        props = fromJsonValue(def.props, record.props)
      } catch (error) {
        throw new InputInvalid({ message: `encoded props failed validation: ${messageOf(error, "unknown error")}` })
      }
      if (typeof record.prepared !== "object" || record.prepared === null) {
        throw new InputInvalid({ message: "encoded snapshot prepared must be an object" })
      }
      const preparedRecord = record.prepared as Record<string, unknown>
      const prepared: Record<string, unknown> = {}
      for (const key of Object.keys(def.prepares)) {
        if (!(key in preparedRecord)) {
          throw new InputInvalid({ message: `encoded snapshot is missing prepared lookup "${key}"` })
        }
        try {
          prepared[key] = fromJsonValue(def.prepares[key]!.service.successSchema, preparedRecord[key])
        } catch (error) {
          throw new InputInvalid({ message: `encoded prepared lookup "${key}" failed validation: ${messageOf(error, "unknown error")}` })
        }
      }
      const timeline = compileTimeline(def, props, prepared)
      try {
        foldModel(def, props, prepared, timeline, def.duration)
      } catch (error) {
        throw new InputInvalid({ message: `encoded snapshot produced an invalid model: ${messageOf(error, "unknown error")}` })
      }
      const snapshot: Snapshot<S> = {
        scene,
        props,
        prepared,
        encoded: { props: record.props as Json, prepared: preparedRecord as Record<string, Json> },
        timeline,
      }
      return snapshot
    },
    catch: (error) =>
      error instanceof CueOutOfRange || error instanceof InputInvalid
        ? error
        : new InputInvalid({ message: messageOf(error, "invalid encoded snapshot") }),
  })

export const frameAt = <S extends AnyScene>(snapshot: Snapshot<S>, frame: number): FrameState | FrameOutOfRange => {
  const def = snapshot.scene["~areia"]
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
    return new FrameOutOfRange({ frame, duration: def.duration })
  }
  return frameStateAt(snapshot, frame)
}

export const render = <S extends AnyScene>(snapshot: Snapshot<S>, frame: number): RenderResult | FrameOutOfRange => {
  const def = snapshot.scene["~areia"]
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
    return new FrameOutOfRange({ frame, duration: def.duration })
  }
  const state = frameStateAt(snapshot, frame)
  const top: RenderFrame = { frame, traces: [] }
  renderStack.push(top)
  let node: unknown
  try {
    node = def.view({
      props: snapshot.props,
      prepared: snapshot.prepared,
      model: state.model,
      tracks: state.tracks,
      derived: state.derived,
      simulations: state.simulations,
      frame,
    })
  } finally {
    renderStack.pop()
  }
  return { node, state, children: top.traces }
}

export const inspectAt = <S extends AnyScene>(snapshot: Snapshot<S>, frame: number): Inspection | FrameOutOfRange => {
  const rendered = render(snapshot, frame)
  if (rendered instanceof FrameOutOfRange) return rendered
  const def = snapshot.scene["~areia"]
  const trackDetails: Record<string, TrackInspection> = {}
  for (const key of Object.keys(def.tracks)) {
    trackDetails[key] = def.tracks[key]!.inspect(frame)
  }
  return {
    ...rendered.state,
    trackDetails,
    timeline: snapshot.timeline.map((entry) => ({ ...entry, fired: entry.frame === frame })),
    children: rendered.children,
  }
}

export const checksums = <S extends AnyScene>(snapshot: Snapshot<S>): ReadonlyArray<string> => {
  const def = snapshot.scene["~areia"]
  const out: string[] = []
  for (let frame = 0; frame < def.duration; frame++) {
    out.push(frameStateAt(snapshot, frame).hash)
  }
  return out
}

export const Video = { prepare, restore, frameAt, render, inspectAt, checksums, hash, renderChild, isScene }
