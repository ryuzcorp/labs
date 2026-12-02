import { Context, Effect, Layer, Schema } from "effect"

export type PrepareArgs<Fields extends Schema.Struct.Fields> = Schema.Struct.Type<Fields>

export type PrepareServiceClass<Self, A extends Schema.Struct.Fields, S extends Schema.Codec<unknown>> =
  Context.ServiceClass<
    Self,
    string,
    (args: Schema.Struct.Type<A>) => Effect.Effect<Schema.Schema.Type<S>, unknown, never>
  > & {
    readonly prepareName: string
    readonly argsSchema: Schema.Struct<A>
    readonly successSchema: S
    toLayer<E, R>(
      make: Effect.Effect<
        (args: Schema.Struct.Type<A>) => Effect.Effect<Schema.Schema.Type<S>, unknown, never>,
        E,
        R
      >,
    ): Layer.Layer<Self, E, R>
  }

export interface AnyPrepareService {
  readonly prepareName: string
  readonly argsSchema: Schema.Codec<unknown>
  readonly successSchema: Schema.Codec<unknown>
}
export const Service = <Self>(): (<A extends Schema.Struct.Fields, S extends Schema.Codec<unknown>>(
  name: string,
  spec: { readonly args: A; readonly success: S },
) => PrepareServiceClass<Self, A, S>) => {
  const factory = <A extends Schema.Struct.Fields, S extends Schema.Codec<unknown>>(
    name: string,
    spec: { readonly args: A; readonly success: S },
  ) => {
    const argsSchema = Schema.Struct(spec.args)
    type Fn = (args: Schema.Struct.Type<A>) => Effect.Effect<Schema.Schema.Type<S>, unknown, never>
    const base = Context.Service<Self, Fn>()(name)
    class PrepareLookup extends base {
      static readonly prepareName: string = name
      static readonly argsSchema = argsSchema
      static readonly successSchema = spec.success
      static toLayer<E, R>(make: Effect.Effect<Fn, E, R>): Layer.Layer<Self, E, R> {
        return Layer.effect(PrepareLookup, make)
      }
    }
    return PrepareLookup
  }
  return factory
}

export const Prepare = { Service }
