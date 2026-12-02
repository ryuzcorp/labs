import { KeyframesInvalid } from "./errors.ts"

export type Ease = "linear" | "easeOut"

export interface Keyframe {
  readonly frame: number
  readonly value: number
  readonly ease?: Ease
}

export interface KeyframeInspection {
  readonly value: number
  readonly activeKeyframes: readonly Keyframe[]
  readonly easing: Ease | "hold"
  readonly segmentProgress: number
}

export interface KeyframeCurve {
  readonly sample: (frame: number) => number
  readonly inspect: (frame: number) => KeyframeInspection
}

const isEase = (ease: unknown): ease is Ease => ease === "linear" || ease === "easeOut"

// Plain multiplication, not `**`: IEEE products round identically on every engine; pow does not.
const applyEase = (ease: Ease, t: number): number => {
  if (ease === "linear") return t
  const u = 1 - t
  return 1 - u * u * u
}

const validate = (frames: readonly Keyframe[]): void => {
  if (frames.length === 0) {
    throw new KeyframesInvalid({ message: "keyframes requires at least one keyframe" })
  }
  for (const kf of frames) {
    if (!Number.isSafeInteger(kf.frame) || kf.frame < 0) {
      throw new KeyframesInvalid({ message: `keyframe frame must be a nonnegative safe integer, got ${String(kf.frame)}` })
    }
    if (typeof kf.value !== "number" || !Number.isFinite(kf.value)) {
      throw new KeyframesInvalid({ message: `keyframe value must be finite, got ${String(kf.value)}` })
    }
    if (kf.ease !== undefined && !isEase(kf.ease)) {
      throw new KeyframesInvalid({ message: `keyframe ease must be "linear" or "easeOut", got ${String(kf.ease)}` })
    }
  }
  for (let i = 1; i < frames.length; i++) {
    if (frames[i]!.frame <= frames[i - 1]!.frame) {
      throw new KeyframesInvalid({ message: "keyframe frames must be strictly increasing" })
    }
  }
}

export const curve = (frames: readonly Keyframe[]): KeyframeCurve => {
  if (!Array.isArray(frames)) {
    throw new KeyframesInvalid({ message: "keyframes must be a plain array of keyframes" })
  }
  validate(frames)
  const first = frames[0]!
  const last = frames[frames.length - 1]!
  const locate = (frame: number): number => {
    let lo = 0
    let hi = frames.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (frames[mid]!.frame < frame) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    return lo
  }
  const sample = (frame: number): number => inspect(frame).value
  const inspect = (frame: number): KeyframeInspection => {
    if (frame <= first.frame) {
      return { value: first.value, activeKeyframes: [first], easing: "hold", segmentProgress: 0 }
    }
    if (frame >= last.frame) {
      return { value: last.value, activeKeyframes: [last], easing: "hold", segmentProgress: 1 }
    }
    const idx = locate(frame)
    const at = frames[idx]!
    if (at.frame === frame) {
      return { value: at.value, activeKeyframes: [at], easing: at.ease ?? "linear", segmentProgress: 0 }
    }
    const a = frames[idx - 1]!
    const b = at
    const t = (frame - a.frame) / (b.frame - a.frame)
    const easing: Ease = b.ease ?? "linear"
    return {
      value: a.value + applyEase(easing, t) * (b.value - a.value),
      activeKeyframes: [a, b],
      easing,
      segmentProgress: t,
    }
  }
  return { sample, inspect }
}
