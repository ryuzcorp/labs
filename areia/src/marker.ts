import { Schema } from "effect"
import { TimelineInvalid } from "./errors.ts"

export type MarkerPayload<Fields extends Schema.Struct.Fields> = {
  readonly [K in keyof Fields]: Schema.Schema.Type<Fields[K]>
}

export type MarkerValue<Tag extends string, Fields extends Schema.Struct.Fields> =
  MarkerPayload<Fields> & { readonly _tag: Tag }

export type MarkerConstructor<Tag extends string, Payload> =
  keyof Payload extends never ? {
    (): Payload & { readonly _tag: Tag }
    readonly tag: Tag
    readonly "~markers": Payload & { readonly _tag: Tag }
  } : {
    (payload: Payload): Payload & { readonly _tag: Tag }
    readonly tag: Tag
    readonly "~markers": Payload & { readonly _tag: Tag }
  }

export type MarkerUnion<Defs extends Record<string, Schema.Struct.Fields>> = {
  [Tag in keyof Defs & string]: MarkerValue<Tag, Defs[Tag]>
}[keyof Defs & string]

export type MarkerEnum<Defs extends Record<string, Schema.Struct.Fields>> = {
  readonly [Tag in keyof Defs & string]: MarkerConstructor<Tag, MarkerPayload<Defs[Tag]>>
} & {
  readonly schema: Schema.Codec<MarkerUnion<Defs>>
  readonly tags: ReadonlyArray<keyof Defs & string>
}

export interface PlacedMarker<Marker = unknown> {
  readonly frame: number
  readonly marker: Marker
}

export interface MarkerRule<Trigger = unknown, Produced = unknown> {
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
      throw new TimelineInvalid({ message: `Invalid payload for marker "${tag}"` })
    }
    return value
  }
  return Object.assign(callable, { tag })
}

export const TaggedEnum = <Defs extends Record<string, Schema.Struct.Fields>>(
  defs: Defs,
): MarkerEnum<Defs> => {
  const tags = Object.keys(defs) as Array<keyof Defs & string>
  const members = tags.map((tag) => Schema.Struct({ _tag: Schema.Literal(tag), ...defs[tag] }))
  // A timeline with no markers uses `Marker.TaggedEnum({})`: nothing can be constructed or scheduled.
  const schema = members.length === 0 ? Schema.Never : Schema.Union(members)
  const out: Record<string, unknown> = { schema, tags: [...tags] }
  for (const tag of tags) {
    out[tag] = buildConstructor(tag, defs[tag])
  }
  return out as unknown as MarkerEnum<Defs>
}

export type TriggerOf<Ctor> = Ctor extends { readonly "~markers": infer Value } ? Value : never

export const at = <Marker>(frame: number, marker: Marker): PlacedMarker<Marker> => ({ frame, marker })

export const after = <Tag extends string, Trigger, Produced>(
  trigger: { readonly tag: Tag; readonly "~markers": Trigger },
  delay: number,
  make: (trigger: Trigger) => Produced,
): MarkerRule<Trigger, Produced> => ({ triggerTag: trigger.tag, delay, make })

export const Marker = { TaggedEnum, at, after }
