import { Schema } from "effect"
import { SceneInvalid } from "./errors.ts"

export type CuePayload<Fields extends Schema.Struct.Fields> = {
  readonly [K in keyof Fields]: Schema.Schema.Type<Fields[K]>
}

export type CueValue<Tag extends string, Fields extends Schema.Struct.Fields> =
  CuePayload<Fields> & { readonly _tag: Tag }

export type CueConstructor<Tag extends string, Payload> =
  keyof Payload extends never ? {
    (): Payload & { readonly _tag: Tag }
    readonly tag: Tag
    readonly "~cue": Payload & { readonly _tag: Tag }
  } : {
    (payload: Payload): Payload & { readonly _tag: Tag }
    readonly tag: Tag
    readonly "~cue": Payload & { readonly _tag: Tag }
  }

export type CueUnion<Defs extends Record<string, Schema.Struct.Fields>> = {
  [Tag in keyof Defs & string]: CueValue<Tag, Defs[Tag]>
}[keyof Defs & string]

export type CueEnum<Defs extends Record<string, Schema.Struct.Fields>> = {
  readonly [Tag in keyof Defs & string]: CueConstructor<Tag, CuePayload<Defs[Tag]>>
} & {
  readonly schema: Schema.Codec<CueUnion<Defs>>
  readonly tags: ReadonlyArray<keyof Defs & string>
}

export interface ScheduledCue<Cue = unknown> {
  readonly frame: number
  readonly cue: Cue
}

export interface CueRule<Trigger = unknown, Produced = unknown> {
  readonly triggerTag: string
  readonly delay: number
  make(trigger: Trigger): Produced
}

const buildConstructor = (tag: string, fields: Schema.Struct.Fields): unknown => {
  const tagSchema = Schema.Struct({ _tag: Schema.Literal(tag), ...fields })
  const isValid = Schema.is(tagSchema)
  const callable = (...args: ReadonlyArray<unknown>): unknown => {
    const raw = args.length > 0 ? args[0] : {}
    const payload = typeof raw === "object" && raw !== null ? raw : {}
    const value = { ...payload, _tag: tag }
    if (!isValid(value)) {
      throw new SceneInvalid({ message: `Invalid payload for cue "${tag}"` })
    }
    return value
  }
  return Object.assign(callable, { tag })
}

export const TaggedEnum = <Defs extends Record<string, Schema.Struct.Fields>>(
  defs: Defs,
): CueEnum<Defs> => {
  const tags = Object.keys(defs) as Array<keyof Defs & string>
  const members = tags.map((tag) => Schema.Struct({ _tag: Schema.Literal(tag), ...defs[tag] }))
  // A scene with no cues uses `Cue.TaggedEnum({})`: nothing can be constructed or scheduled.
  const schema = members.length === 0 ? Schema.Never : Schema.Union(members)
  const out: Record<string, unknown> = { schema, tags: [...tags] }
  for (const tag of tags) {
    out[tag] = buildConstructor(tag, defs[tag])
  }
  return out as unknown as CueEnum<Defs>
}

export type TriggerOf<Ctor> = Ctor extends { readonly "~cue": infer Value } ? Value : never

export const at = <Cue>(frame: number, cue: Cue): ScheduledCue<Cue> => ({ frame, cue })

export const after = <Tag extends string, Trigger, Produced>(
  trigger: { readonly tag: Tag; readonly "~cue": Trigger },
  delay: number,
  make: (trigger: Trigger) => Produced,
): CueRule<Trigger, Produced> => ({ triggerTag: trigger.tag, delay, make })

export const Cue = { TaggedEnum, at, after }
