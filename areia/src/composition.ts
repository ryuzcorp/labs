import { Effect, Schema } from "effect"
import { CompositionInvalid, FrameOutOfRange, InputInvalid, PreparationFailed, PropsInvalid } from "./errors.ts"
import type { Track } from "./track.ts"
import type { Ease, Keyframe, TrackInspection } from "./track.ts"

export type { Ease, Keyframe, TrackInspection }

export interface SampleContext<Input, Tracks extends Record<string, Track>> {
  readonly frame: number
  readonly input: Input
  readonly tracks: { readonly [K in keyof Tracks]: number }
}

export interface Composition<
  Props,
  Input,
  Tracks extends Record<string, Track>,
  Frame,
  E = never,
  R = never,
> {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly fps: number
  readonly durationInFrames: number
  readonly propsSchema: Schema.Codec<Props>
  readonly inputSchema: Schema.Codec<Input>
  readonly tracks: Tracks
  readonly prepareProps: (props: Props) => Effect.Effect<Input, E, R>
  readonly sampleFrame: (ctx: SampleContext<Input, Tracks>) => Frame
}

export interface Prepared<
  Props,
  Input,
  Tracks extends Record<string, Track>,
  Frame,
  E = never,
  R = never,
> {
  readonly composition: Composition<Props, Input, Tracks, Frame, E, R>
  readonly input: Input
  readonly encodedInput: unknown
}

export type SampleAtResult<Frame> = { readonly _tag: "Success"; readonly value: Frame } | FrameOutOfRange

export interface Inspection<Frame> {
  readonly _tag: "Inspection"
  readonly frame: number
  readonly time: number
  readonly output: Frame
  readonly tracks: Readonly<Record<string, TrackInspection>>
}

export type InspectAtResult<Frame> = Inspection<Frame> | FrameOutOfRange

export type FrameOf<C> = C extends Composition<any, any, any, infer F, any, any> ? F : never
export type InputOf<C> = C extends Composition<any, infer I, any, any, any, any> ? I : never

export function make<
  PropsSchema extends Schema.Schema<any>,
  InputSchema extends Schema.Schema<any>,
  Tracks extends Record<string, Track>,
  Frame,
  E,
  R,
>(
  id: string,
  config: {
    readonly props: PropsSchema
    readonly input: InputSchema
    readonly prepare: (props: PropsSchema["Type"]) => Effect.Effect<InputSchema["Type"], E, R>
    readonly tracks: Tracks
    readonly sample: (ctx: SampleContext<InputSchema["Type"], Tracks>) => Frame
    readonly width: number
    readonly height: number
    readonly fps: number
    readonly durationInFrames: number
  },
): Composition<PropsSchema["Type"], InputSchema["Type"], Tracks, Frame, E, R>
export function make<PropsSchema extends Schema.Schema<any>, Tracks extends Record<string, Track>, Frame>(
  id: string,
  config: {
    readonly props: PropsSchema
    readonly tracks: Tracks
    readonly sample: (ctx: SampleContext<PropsSchema["Type"], Tracks>) => Frame
    readonly width: number
    readonly height: number
    readonly fps: number
    readonly durationInFrames: number
  },
): Composition<PropsSchema["Type"], PropsSchema["Type"], Tracks, Frame>
export function make(
  id: string,
  config: {
    readonly props: Schema.Codec<any>
    readonly input?: Schema.Codec<any>
    readonly prepare?: (props: any) => Effect.Effect<any, any, any>
    readonly tracks: Record<string, Track>
    readonly sample: (ctx: SampleContext<any, Record<string, Track>>) => unknown
    readonly width: number
    readonly height: number
    readonly fps: number
    readonly durationInFrames: number
  },
): Composition<any, any, Record<string, Track>, unknown, any, any> {
  if (typeof id !== "string" || id.length === 0) {
    throw new CompositionInvalid({ message: "composition id must be a non-empty string" })
  }
  for (const name of ["width", "height", "fps", "durationInFrames"] as const) {
    const value: unknown = config[name]
    if (!Number.isSafeInteger(value) || (value as number) <= 0) {
      throw new CompositionInvalid({ message: `composition ${name} must be a positive safe integer, got ${String(value)}` })
    }
  }
  if (config.width % 2 !== 0 || config.height % 2 !== 0) {
    throw new CompositionInvalid({ message: `composition width and height must be even, got ${config.width}x${config.height}` })
  }
  const hasInput = "input" in config || "prepare" in config
  if (hasInput && (config.input === undefined || config.prepare === undefined)) {
    throw new CompositionInvalid({ message: "composition input and prepare must be provided together" })
  }
  const propsSchema = config.props
  const inputSchema = hasInput ? config.input! : propsSchema
  const prepareProps = hasInput
    ? config.prepare!
    : (props: unknown) => Effect.succeed(props)
  return {
    id,
    width: config.width,
    height: config.height,
    fps: config.fps,
    durationInFrames: config.durationInFrames,
    propsSchema,
    inputSchema,
    tracks: config.tracks,
    prepareProps,
    sampleFrame: config.sample,
  }
}

const messageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.length > 0 ? error.message : fallback

export const prepare = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  composition: Composition<Props, Input, Tracks, Frame, E, R>,
  rawProps: unknown,
): Effect.Effect<Prepared<Props, Input, Tracks, Frame, E, R>, PropsInvalid | PreparationFailed | E, R> =>
  Effect.flatMap(
    Effect.try({
      try: () => Schema.decodeUnknownSync(composition.propsSchema)(rawProps),
      catch: (error) => new PropsInvalid({ message: messageOf(error, "props failed validation") }),
    }),
    (props) =>
      Effect.flatMap(
        composition.prepareProps(props),
        (input) =>
          Effect.try({
            try: () => {
              const codec = Schema.toCodecJson(composition.inputSchema)
              const encodedInput = Schema.encodeSync(codec)(input)
              const roundTripped = Schema.decodeUnknownSync(codec)(encodedInput)
              return { composition, input: roundTripped, encodedInput }
            },
            catch: (error) => new PreparationFailed({ message: messageOf(error, "input JSON round-trip failed") }),
          }),
      ),
  )

export const restore = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  composition: Composition<Props, Input, Tracks, Frame, E, R>,
  encodedInput: unknown,
): Effect.Effect<Prepared<Props, Input, Tracks, Frame, E, R>, InputInvalid> =>
  Effect.try({
    try: () => {
      const codec = Schema.toCodecJson(composition.inputSchema)
      const input = Schema.decodeUnknownSync(codec)(encodedInput)
      return { composition, input, encodedInput }
    },
    catch: (error) => new InputInvalid({ message: messageOf(error, "encoded input failed validation") }),
  })

const checkFrame = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  composition: Composition<Props, Input, Tracks, Frame, E, R>,
  frame: number,
): FrameOutOfRange | undefined =>
  !Number.isSafeInteger(frame) || frame < 0 || frame >= composition.durationInFrames
    ? new FrameOutOfRange({ frame, durationInFrames: composition.durationInFrames })
    : undefined

const evaluate = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  prepared: Prepared<Props, Input, Tracks, Frame, E, R>,
  frame: number,
): Frame => {
  const tracks = {} as { -readonly [K in keyof Tracks]: number }
  for (const key of Object.keys(prepared.composition.tracks) as (keyof Tracks)[]) {
    tracks[key] = prepared.composition.tracks[key]!.sample(frame)
  }
  return prepared.composition.sampleFrame({ frame, input: prepared.input, tracks })
}

export const sampleAt = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  prepared: Prepared<Props, Input, Tracks, Frame, E, R>,
  frame: number,
): SampleAtResult<Frame> => {
  const outOfRange = checkFrame(prepared.composition, frame)
  if (outOfRange !== undefined) return outOfRange
  return { _tag: "Success", value: evaluate(prepared, frame) }
}

export const inspectAt = <Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  prepared: Prepared<Props, Input, Tracks, Frame, E, R>,
  frame: number,
): InspectAtResult<Frame> => {
  const outOfRange = checkFrame(prepared.composition, frame)
  if (outOfRange !== undefined) return outOfRange
  const tracks = {} as Record<string, TrackInspection>
  for (const [key, track] of Object.entries(prepared.composition.tracks)) {
    tracks[key] = track.inspect(frame)
  }
  return {
    _tag: "Inspection",
    frame,
    time: frame / prepared.composition.fps,
    output: evaluate(prepared, frame),
    tracks,
  }
}

export const Composition = { make, prepare, restore, sampleAt, inspectAt }
