import type { Rng } from "../simulation.ts"

/** Fisher–Yates permutation of `0..length-1` driven by a seeded generator. */
export const shuffledOrder = (length: number, rng: Rng): number[] => {
  const order = Array.from({ length }, (_, index) => index)
  for (let i = length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1)
    const held = order[i]!
    order[i] = order[j]!
    order[j] = held
  }
  return order
}
