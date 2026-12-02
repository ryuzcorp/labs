import type { Schema } from "effect"

export interface Rng {
  next(): number
  range(min: number, max: number): number
  int(min: number, maxExclusive: number): number
}

export type RngCheckpoint = readonly [number, number, number, number]

export interface StatefulRng extends Rng {
  save(): RngCheckpoint
  load(checkpoint: RngCheckpoint): void
}

const hashSeed = (input: string): RngCheckpoint => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  let h3 = 0x9e3779b9
  let h4 = 0x85ebca6b
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
    h3 = Math.imul(h3 ^ ch, 2246822519)
    h4 = Math.imul(h4 ^ ch, 3266489917)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909)
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909)
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

class Sfc32Rng implements StatefulRng {
  private a: number
  private b: number
  private c: number
  private d: number

  constructor(seed: string) {
    const [a, b, c, d] = hashSeed(seed)
    this.a = a
    this.b = b
    this.c = c
    this.d = d
  }

  next(): number {
    let a = this.a
    let b = this.b
    let c = this.c
    let d = this.d
    const t = ((a + b) | 0) + d | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    this.a = a
    this.b = b
    this.c = c
    this.d = d
    return (t >>> 0) / 4294967296
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min)
  }

  int(min: number, maxExclusive: number): number {
    return min + Math.floor(this.next() * (maxExclusive - min))
  }

  save(): RngCheckpoint {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0]
  }

  load(checkpoint: RngCheckpoint): void {
    this.a = checkpoint[0]
    this.b = checkpoint[1]
    this.c = checkpoint[2]
    this.d = checkpoint[3]
  }
}

export const createRng = (seed: string): StatefulRng => new Sfc32Rng(seed)

export interface StepContext<TimelineState, Params, Prepared> {
  readonly frame: number
  readonly rng: Rng
  readonly params: Params
  readonly prepared: Prepared
  readonly state: TimelineState
  readonly keyframes: Record<string, number>
}

export interface GeneratorSpec<State = unknown, TimelineState = unknown, Params = unknown, Prepared = unknown> {
  readonly state: Schema.Codec<State>
  readonly seed: string
  readonly init: (ctx: { readonly params: Params; readonly prepared: Prepared }) => State
  step(state: State, ctx: StepContext<TimelineState, Params, Prepared>): State
  readonly checkpointEvery?: number | undefined
}

export const make = <State, TimelineState = unknown, Params = unknown, Prepared = unknown>(
  spec: GeneratorSpec<State, TimelineState, Params, Prepared>,
): GeneratorSpec<State, TimelineState, Params, Prepared> => spec

export const Generator = { make }
