import { Effect, Schema } from "effect"
import type { Layer } from "effect"
import {
  MarkerOutOfRange,
  FrameOutOfRange,
  InputInvalid,
  PreparationFailed,
  ParamsInvalid,
  TimelineInvalid,
} from "./errors.ts"
import type { MarkerRule, PlacedMarker } from "./marker.ts"
import type { KeyframeCurve, KeyframeInspection } from "./keyframes.ts"
import type { AnyPrepareService } from "./prepare.ts"
import type { RngCheckpoint, GeneratorSpec, StatefulRng } from "./generator.ts"
import { createRng } from "./generator.ts"

export type Json =
  | string
  | number
  | boolean
  | null
  | { readonly [key: string]: Json }
  | ReadonlyArray<Json>

export type EvolvePatch<State> = {
  readonly [K in keyof State]?: State[K] | ((prev: State[K]) => State[K])
}

export interface Evolver<State = unknown, Params = unknown, Prepared = Record<string, unknown>> {
  readonly state: State
  readonly frame: number
  readonly params: Params
  readonly prepared: Prepared
  readonly evolve: (patch: EvolvePatch<State>) => State
}

export interface DeriveContext<
  Params = unknown,
  Prepared = Record<string, unknown>,
  State = unknown,
  Keyframes extends Record<string, number> = Record<string, number>,
> {
  readonly params: Params
  readonly prepared: Prepared
  readonly state: State
  readonly keyframes: Keyframes
  readonly frame: number
}

export interface ViewContext<
  Params = unknown,
  Prepared = Record<string, unknown>,
  State = unknown,
  Keyframes extends Record<string, number> = Record<string, number>,
  Derived = unknown,
  Generators = Record<string, unknown>,
> extends DeriveContext<Params, Prepared, State, Keyframes> {
  readonly derived: Derived
  readonly generators: Generators
}

export interface AnyTimeline {
  readonly "~areia": TimelineDefinition
  readonly name: string
  readonly resolution: { readonly width: number; readonly height: number }
  readonly frameRate: number
  readonly duration: number
}

/** Runtime check for a value produced by `Timeline.define(...).make(...)` (a callable object). */
export const isTimeline = (value: unknown): value is AnyTimeline => {
  if (typeof value !== "function" && (typeof value !== "object" || value === null)) return false
  if (!("~areia" in value)) return false
  if (!("name" in value) || typeof value.name !== "string") return false
  if (!("resolution" in value) || typeof value.resolution !== "object" || value.resolution === null) return false
  const resolution = value.resolution as { readonly width?: unknown; readonly height?: unknown }
  if (typeof resolution.width !== "number" || typeof resolution.height !== "number") return false
  if (!("frameRate" in value) || typeof value.frameRate !== "number") return false
  if (!("duration" in value) || typeof value.duration !== "number") return false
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

export interface TimelineDefinition {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly frameRate: number
  readonly duration: number
  readonly params: Schema.Codec<unknown>
  readonly state: Schema.Codec<unknown>
  readonly markers: { readonly schema: Schema.Codec<unknown>; readonly tags: ReadonlyArray<string> }
  readonly keyframes: Readonly<Record<string, KeyframeCurve>>
  readonly prepares: Readonly<
    Record<
      string,
      {
        readonly service: AnyPrepareService &
          Effect.Effect<(args: never) => Effect.Effect<unknown, unknown, never>, never, unknown>
        readonly args: (ctx: { readonly params: unknown }) => unknown
      }
    >
  >
  readonly init: (ctx: { readonly params: unknown; readonly prepared: Record<string, unknown> }) => unknown
  readonly placeMarkers: (ctx: { readonly params: unknown; readonly prepared: Record<string, unknown> }) => ReadonlyArray<PlacedMarker>
  readonly rules: ReadonlyArray<MarkerRule>
  readonly evolve: Readonly<Record<string, (self: Evolver, marker: unknown) => unknown>>
  readonly derive: (ctx: DeriveContext) => unknown
  readonly generators: Readonly<Record<string, GeneratorSpec>>
  readonly view: (ctx: ViewContext) => unknown
  readonly layer: Layer.Layer<unknown, never, never> | undefined
}

export type RequirementsOf<S> = "~requirements" extends keyof S
  ? S extends { readonly "~requirements"?: infer R } ? Exclude<R, undefined>
  : never
  : never

export interface Snapshot<Timeline = AnyTimeline> {
  readonly timeline: Timeline
  readonly params: unknown
  readonly prepared: Record<string, unknown>
  readonly encoded: { readonly params: Json; readonly prepared: Record<string, Json> }
  readonly markers: ReadonlyArray<IndexedMarker>
}

export interface IndexedMarker {
  readonly frame: number
  readonly marker: { readonly _tag: string }
  readonly source: "placed" | "rule"
}

export interface FrameSample {
  readonly frame: number
  readonly time: number
  readonly timecode: string
  readonly markers: ReadonlyArray<{ readonly _tag: string }>
  readonly state: unknown
  readonly keyframes: Record<string, number>
  readonly derived: unknown
  readonly generators: Record<string, unknown>
  readonly hash: string
}

export interface ClipTrace {
  readonly name: string
  readonly start: number
  readonly localFrame: number
  readonly markers: ReadonlyArray<string>
  readonly state: unknown
  readonly clips: ReadonlyArray<ClipTrace>
}

export interface Inspection extends FrameSample {
  readonly keyframeDetails: Record<string, KeyframeInspection>
  readonly markerIndex: ReadonlyArray<IndexedMarker & { readonly fired: boolean }>
  readonly clips: ReadonlyArray<ClipTrace>
}

export interface RenderResult {
  readonly node: unknown
  readonly sample: FrameSample
  readonly clips: ReadonlyArray<ClipTrace>
}

export interface ClipPlacement<Params = unknown> {
  readonly start: number
  readonly duration?: number | undefined
  readonly params: Params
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
const tagOf = (marker: unknown): string => {
  if (typeof marker !== "object" || marker === null || !("_tag" in marker) || typeof marker._tag !== "string") {
    throw new TimelineInvalid({ message: "marker values must be objects with a string _tag" })
  }
  return marker._tag
}

interface CompiledEntry {
  readonly frame: number
  readonly marker: unknown
  readonly source: "placed" | "rule"
  readonly order: number
}

const compileMarkers = (
  def: TimelineDefinition,
  params: unknown,
  prepared: Record<string, unknown>,
): IndexedMarker[] => {
  let placed: ReadonlyArray<PlacedMarker>
  try {
    placed = def.placeMarkers({ params, prepared })
  } catch (error) {
    throw new TimelineInvalid({ message: `markers failed: ${messageOf(error, "unknown error")}` })
  }
  const isMarker = Schema.is(def.markers.schema)
  const entries: CompiledEntry[] = []
  let order = 0
  for (const item of placed) {
    const frame = item.frame
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
      throw new MarkerOutOfRange({
        message: `placed marker for frame ${String(frame)} is outside [0, ${def.duration})`,
        frame: typeof frame === "number" ? frame : Number.NaN,
      })
    }
    if (!isMarker(item.marker)) {
      throw new TimelineInvalid({ message: `placed marker at frame ${frame} failed validation` })
    }
    entries.push({ frame, marker: item.marker, source: "placed", order: order++ })
  }
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const tag = tagOf(entry.marker)
    for (const rule of def.rules) {
      if (rule.triggerTag !== tag) continue
      const target = entry.frame + rule.delay
      if (target >= def.duration) continue
      let produced: unknown
      try {
        produced = rule.make(entry.marker)
      } catch (error) {
        throw new TimelineInvalid({ message: `rule for "${rule.triggerTag}" failed: ${messageOf(error, "unknown error")}` })
      }
      tagOf(produced)
      if (!isMarker(produced)) {
        throw new TimelineInvalid({ message: `rule for "${rule.triggerTag}" produced an invalid marker` })
      }
      entries.push({ frame: target, marker: produced, source: "rule", order: order++ })
    }
  }
  entries.sort((a, b) => a.frame - b.frame || a.order - b.order)
  return entries.map(({ frame, marker, source }) => ({ frame, marker: marker as { _tag: string }, source }))
}

const applyPatch = (state: unknown, patch: unknown): unknown => {
  if (typeof state !== "object" || state === null) {
    throw new TimelineInvalid({ message: "evolve requires an object state" })
  }
  if (typeof patch !== "object" || patch === null) {
    throw new TimelineInvalid({ message: "evolve patch must be an object" })
  }
  const current = state as Record<string, unknown>
  const next: Record<string, unknown> = { ...current }
  for (const key of Object.keys(patch)) {
    const change = (patch as Record<string, unknown>)[key]
    next[key] = typeof change === "function" ? (change as (prev: unknown) => unknown)(current[key]) : change
  }
  return next
}

const foldState = (
  def: TimelineDefinition,
  params: unknown,
  prepared: Record<string, unknown>,
  markers: ReadonlyArray<IndexedMarker>,
  upto: number,
): unknown => {
  let state: unknown
  try {
    state = def.init({ params, prepared })
  } catch (error) {
    throw new TimelineInvalid({ message: `init failed: ${messageOf(error, "unknown error")}` })
  }
  const isState = Schema.is(def.state)
  if (!isState(state)) {
    throw new TimelineInvalid({ message: "init returned a state that failed validation" })
  }
  for (const entry of markers) {
    if (entry.frame > upto) break
    const handler = def.evolve[entry.marker._tag]
    if (handler === undefined) continue
    const marker = entry.marker
    let current = state
    const evolver: Evolver = {
      state,
      frame: entry.frame,
      params,
      prepared,
      evolve: (patch) => {
        current = applyPatch(current, patch)
        return current
      },
    }
    let out: unknown
    try {
      out = handler(evolver, marker)
    } catch (error) {
      throw new TimelineInvalid({ message: `evolve for "${entry.marker._tag}" failed: ${messageOf(error, "unknown error")}` })
    }
    state = out === undefined ? current : out
  }
  if (!isState(state)) {
    throw new TimelineInvalid({ message: "evolve produced a state that failed validation" })
  }
  return state
}

interface GenCheckpoint {
  readonly state: unknown
  readonly rng: RngCheckpoint
}

const genCaches = new WeakMap<object, Map<string, Map<number, GenCheckpoint>>>()

const genStateAt = (
  snapshotKey: object,
  def: TimelineDefinition,
  genName: string,
  frame: number,
  ctxBase: { readonly params: unknown; readonly prepared: Record<string, unknown>; readonly state: unknown; readonly keyframes: Record<string, number> },
): unknown => {
  const spec = def.generators[genName]!
  const every = spec.checkpointEvery ?? 30
  let perSnapshot = genCaches.get(snapshotKey)
  if (perSnapshot === undefined) {
    perSnapshot = new Map()
    genCaches.set(snapshotKey, perSnapshot)
  }
  let checkpoints = perSnapshot.get(genName)
  if (checkpoints === undefined) {
    checkpoints = new Map()
    perSnapshot.set(genName, checkpoints)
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
    rng = createRng(`${def.name}/${genName}/${String(spec.seed)}`)
    rng.load(hit.rng)
    start = best + 1
  } else {
    try {
      state = spec.init({ params: ctxBase.params, prepared: ctxBase.prepared })
    } catch (error) {
      throw new TimelineInvalid({ message: `generator "${genName}" init failed: ${messageOf(error, "unknown error")}` })
    }
    rng = createRng(`${def.name}/${genName}/${String(spec.seed)}`)
    start = 0
  }
  for (let current = start; current <= frame; current++) {
    try {
      state = spec.step(state, {
        frame: current,
        rng,
        params: ctxBase.params,
        prepared: ctxBase.prepared,
        state: ctxBase.state,
        keyframes: ctxBase.keyframes,
      })
    } catch (error) {
      throw new TimelineInvalid({ message: `generator "${genName}" step failed at frame ${current}: ${messageOf(error, "unknown error")}` })
    }
    if (current % every === 0) {
      checkpoints.set(current, { state, rng: rng.save() })
    }
  }
  return state
}

/** Non-drop-frame timecode `HH:MM:SS:FF`; FF is `frame % frameRate`, zero-padded to 2 digits (or more when frameRate > 99). */
const timecodeFor = (frame: number, frameRate: number): string => {
  const ff = frame % frameRate
  const totalSeconds = Math.floor(frame / frameRate)
  const ss = totalSeconds % 60
  const mm = Math.floor(totalSeconds / 60) % 60
  const hh = Math.floor(totalSeconds / 3600)
  const pad2 = (n: number): string => String(n).padStart(2, "0")
  const ffWidth = Math.max(2, String(frameRate - 1).length)
  return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}:${String(ff).padStart(ffWidth, "0")}`
}

const frameSampleAt = (snapshot: Snapshot, frame: number): FrameSample => {
  const def = snapshot.timeline["~areia"]
  const fired = snapshot.markers.filter((entry) => entry.frame === frame).map((entry) => entry.marker)
  const state = foldState(def, snapshot.params, snapshot.prepared, snapshot.markers, frame)
  const keyframes: Record<string, number> = {}
  for (const key of Object.keys(def.keyframes)) {
    keyframes[key] = def.keyframes[key]!.sample(frame)
  }
  let derived: unknown
  try {
    derived = def.derive({ params: snapshot.params, prepared: snapshot.prepared, state, keyframes, frame })
  } catch (error) {
    throw new TimelineInvalid({ message: `derive failed at frame ${frame}: ${messageOf(error, "unknown error")}` })
  }
  const generators: Record<string, unknown> = {}
  for (const genName of Object.keys(def.generators)) {
    generators[genName] = genStateAt(snapshot, def, genName, frame, {
      params: snapshot.params,
      prepared: snapshot.prepared,
      state,
      keyframes,
    })
  }
  return {
    frame,
    time: frame / def.frameRate,
    timecode: timecodeFor(frame, def.frameRate),
    markers: fired,
    state,
    keyframes,
    derived,
    generators,
    hash: hash({ frame, markers: fired, state, keyframes, derived, generators }),
  }
}

interface RenderFrame {
  readonly frame: number
  readonly traces: ClipTrace[]
}

const renderStack: RenderFrame[] = []

const clipSnapshots = new WeakMap<TimelineDefinition, Map<string, Snapshot>>()

const clipSnapshotFor = (child: AnyTimeline, params: unknown): Snapshot => {
  const def = child["~areia"]
  let byParams = clipSnapshots.get(def)
  if (byParams === undefined) {
    byParams = new Map()
    clipSnapshots.set(def, byParams)
  }
  const key = JSON.stringify(canonicalize(params)) ?? "null"
  const hit = byParams.get(key)
  if (hit !== undefined) return hit
  if (!Schema.is(def.params)(params)) {
    throw new TimelineInvalid({ message: `Invalid params for child timeline "${def.name}"` })
  }
  let encodedParams: Json
  try {
    encodedParams = toJsonValue(def.params, params)
  } catch (error) {
    throw new TimelineInvalid({ message: `Child timeline "${def.name}" params are not JSON-encodable: ${messageOf(error, "unknown error")}` })
  }
  const markers = compileMarkers(def, params, {})
  foldState(def, params, {}, markers, def.duration)
  const snapshot: Snapshot = {
    timeline: child,
    params,
    prepared: {},
    encoded: { params: encodedParams, prepared: {} },
    markers,
  }
  byParams.set(key, snapshot)
  return snapshot
}

export const renderClip = <S extends AnyTimeline>(timeline: S, options: ClipPlacement): unknown => {
  const top = renderStack[renderStack.length - 1]
  if (top === undefined) {
    throw new TimelineInvalid({ message: "renderClip must be called during Video.render" })
  }
  const def = timeline["~areia"]
  if (Object.keys(def.prepares).length > 0) {
    throw new TimelineInvalid({ message: `Timeline "${def.name}" has prepares and cannot be used as a clip` })
  }
  const start = options.start
  if (!Number.isSafeInteger(start)) {
    throw new TimelineInvalid({ message: `clip start must be a safe integer, got ${String(start)}` })
  }
  const requested = options.duration ?? def.duration
  if (!Number.isSafeInteger(requested) || requested <= 0) {
    throw new TimelineInvalid({ message: `clip duration must be a positive safe integer, got ${String(requested)}` })
  }
  const effective = Math.min(requested, def.duration)
  const local = top.frame - start
  if (local < 0 || local >= effective) return null
  const snapshot = clipSnapshotFor(timeline, options.params)
  const sample = frameSampleAt(snapshot, local)
  const nested: RenderFrame = { frame: local, traces: [] }
  renderStack.push(nested)
  let node: unknown
  try {
    node = def.view({
      params: snapshot.params,
      prepared: snapshot.prepared,
      state: sample.state,
      keyframes: sample.keyframes,
      derived: sample.derived,
      generators: sample.generators,
      frame: local,
    })
  } finally {
    renderStack.pop()
  }
  top.traces.push({
    name: def.name,
    start,
    localFrame: local,
    markers: sample.markers.map((marker) => marker._tag),
    state: sample.state,
    clips: nested.traces,
  })
  return node
}

export type PrepareError = ParamsInvalid | PreparationFailed | MarkerOutOfRange | TimelineInvalid

const prepareCore = (timeline: AnyTimeline, rawParams: unknown): Effect.Effect<Snapshot, PrepareError, unknown> =>
  Effect.gen(function* () {
    const def = timeline["~areia"]
    const params = yield* Effect.try({
      try: () => Schema.decodeUnknownSync(def.params)(rawParams),
      catch: (error) => new ParamsInvalid({ message: messageOf(error, "params failed validation") }),
    })
    const prepared: Record<string, unknown> = {}
    const encodedPrepared: Record<string, Json> = {}
    for (const key of Object.keys(def.prepares)) {
      const entry = def.prepares[key]!
      const service = entry.service
      const rawArgs = yield* Effect.try({
        try: () => entry.args({ params }),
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
    const encodedParams = yield* Effect.try({
      try: () => toJsonValue(def.params, params),
      catch: (error) => new ParamsInvalid({ message: `params are not JSON-encodable: ${messageOf(error, "unknown error")}` }),
    })
    const markers = yield* Effect.try({
      try: () => compileMarkers(def, params, prepared),
      catch: (error) =>
        error instanceof MarkerOutOfRange || error instanceof TimelineInvalid
          ? error
          : new TimelineInvalid({ message: messageOf(error, "markers failed") }),
    })
    yield* Effect.try({
      try: () => foldState(def, params, prepared, markers, def.duration),
      catch: (error) =>
        error instanceof TimelineInvalid ? error : new TimelineInvalid({ message: messageOf(error, "evolve failed") }),
    })
    return { timeline, params, prepared, encoded: { params: encodedParams, prepared: encodedPrepared }, markers }
  })

export const prepare = <S extends AnyTimeline>(
  timeline: S,
  rawParams: unknown,
): Effect.Effect<Snapshot<S>, PrepareError, RequirementsOf<S>> => {
  const def = timeline["~areia"]
  const provided = def.layer === undefined
    ? prepareCore(timeline, rawParams)
    : Effect.provide(prepareCore(timeline, rawParams), def.layer)
  return provided as Effect.Effect<Snapshot<S>, PrepareError, RequirementsOf<S>>
}

export const restore = <S extends AnyTimeline>(
  timeline: S,
  encoded: unknown,
): Effect.Effect<Snapshot<S>, InputInvalid | MarkerOutOfRange, never> =>
  Effect.try({
    try: () => {
      if (typeof encoded !== "object" || encoded === null) {
        throw new InputInvalid({ message: "encoded snapshot must be an object with params and prepared" })
      }
      const record = encoded as { readonly params?: unknown; readonly prepared?: unknown }
      const def = timeline["~areia"]
      let params: unknown
      try {
        params = fromJsonValue(def.params, record.params)
      } catch (error) {
        throw new InputInvalid({ message: `encoded params failed validation: ${messageOf(error, "unknown error")}` })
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
      const markers = compileMarkers(def, params, prepared)
      try {
        foldState(def, params, prepared, markers, def.duration)
      } catch (error) {
        throw new InputInvalid({ message: `encoded snapshot produced an invalid state: ${messageOf(error, "unknown error")}` })
      }
      const snapshot: Snapshot<S> = {
        timeline,
        params,
        prepared,
        encoded: { params: record.params as Json, prepared: preparedRecord as Record<string, Json> },
        markers,
      }
      return snapshot
    },
    catch: (error) =>
      error instanceof MarkerOutOfRange || error instanceof InputInvalid
        ? error
        : new InputInvalid({ message: messageOf(error, "invalid encoded snapshot") }),
  })

export const frameAt = <S extends AnyTimeline>(snapshot: Snapshot<S>, frame: number): FrameSample | FrameOutOfRange => {
  const def = snapshot.timeline["~areia"]
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
    return new FrameOutOfRange({ frame, duration: def.duration })
  }
  return frameSampleAt(snapshot, frame)
}

export const render = <S extends AnyTimeline>(snapshot: Snapshot<S>, frame: number): RenderResult | FrameOutOfRange => {
  const def = snapshot.timeline["~areia"]
  if (!Number.isSafeInteger(frame) || frame < 0 || frame >= def.duration) {
    return new FrameOutOfRange({ frame, duration: def.duration })
  }
  const sample = frameSampleAt(snapshot, frame)
  const top: RenderFrame = { frame, traces: [] }
  renderStack.push(top)
  let node: unknown
  try {
    node = def.view({
      params: snapshot.params,
      prepared: snapshot.prepared,
      state: sample.state,
      keyframes: sample.keyframes,
      derived: sample.derived,
      generators: sample.generators,
      frame,
    })
  } finally {
    renderStack.pop()
  }
  return { node, sample, clips: top.traces }
}

export const inspectAt = <S extends AnyTimeline>(snapshot: Snapshot<S>, frame: number): Inspection | FrameOutOfRange => {
  const rendered = render(snapshot, frame)
  if (rendered instanceof FrameOutOfRange) return rendered
  const def = snapshot.timeline["~areia"]
  const keyframeDetails: Record<string, KeyframeInspection> = {}
  for (const key of Object.keys(def.keyframes)) {
    keyframeDetails[key] = def.keyframes[key]!.inspect(frame)
  }
  return {
    ...rendered.sample,
    keyframeDetails,
    markerIndex: snapshot.markers.map((entry) => ({ ...entry, fired: entry.frame <= frame })),
    clips: rendered.clips,
  }
}

export const checksums = <S extends AnyTimeline>(snapshot: Snapshot<S>): ReadonlyArray<string> => {
  const def = snapshot.timeline["~areia"]
  const out: string[] = []
  for (let frame = 0; frame < def.duration; frame++) {
    out.push(frameSampleAt(snapshot, frame).hash)
  }
  return out
}

export const Video = { prepare, restore, frameAt, render, inspectAt, checksums, hash, renderClip, isTimeline }
