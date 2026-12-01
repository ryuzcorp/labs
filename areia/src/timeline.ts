import { CompositionInvalid } from "./errors.ts"

export interface SequenceWindow {
  readonly from: number
  readonly duration: number
}

const sequence = (window: SequenceWindow, frame: number): number | undefined => {
  if (!Number.isSafeInteger(window.from) || window.from < 0) {
    throw new CompositionInvalid({ message: `sequence from must be a nonnegative safe integer, got ${String(window.from)}` })
  }
  if (!Number.isSafeInteger(window.duration) || window.duration <= 0) {
    throw new CompositionInvalid({ message: `sequence duration must be a positive safe integer, got ${String(window.duration)}` })
  }
  if (typeof frame !== "number" || frame < window.from || frame >= window.from + window.duration) {
    return undefined
  }
  return frame - window.from
}

export const Timeline = { sequence }
