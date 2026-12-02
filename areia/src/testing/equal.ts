export const deepEqual = (left: unknown, right: unknown): boolean => {
  if (Object.is(left, right)) return true
  if (typeof left !== typeof right) return false
  if (left === null || right === null) return false
  if (typeof left !== "object" || typeof right !== "object") return false
  if (Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false
    if (left.length !== right.length) return false
    return left.every((item, index) => deepEqual(item, right[index]))
  }
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  const leftKeys = Object.keys(leftRecord)
  const rightKeys = Object.keys(rightRecord)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    if (!Object.prototype.hasOwnProperty.call(rightRecord, key)) return false
    if (!deepEqual(leftRecord[key], rightRecord[key])) return false
  }
  return true
}

export const toJson = (value: unknown): string => {
  try {
    const seen = new Set<unknown>()
    const json = JSON.stringify(value, (_key, nested: unknown) => {
      if (typeof nested === "object" && nested !== null) {
        if (seen.has(nested)) return "[Circular]"
        seen.add(nested)
      }
      return nested
    })
    return json ?? "undefined"
  } catch {
    return String(value)
  }
}

export const asRecord = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null) return {}
  return value as Record<string, unknown>
}
