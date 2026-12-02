import type { VNode } from "../dom/vnode.ts"

export type Locator =
  | { readonly kind: "text"; readonly pattern: string | RegExp }
  | { readonly kind: "tag"; readonly tag: string }

export const Locator = {
  text: (pattern: string | RegExp): Locator => ({ kind: "text", pattern }),
  tag: (tag: string): Locator => ({ kind: "tag", tag }),
}

export const describeLocator = (locator: Locator): string =>
  locator.kind === "tag" ? `<${locator.tag}>` : `with text ${String(locator.pattern)}`

export const normalizeText = (raw: string): string => raw.replace(/[ \t\n\f\r\v\u2028\u2029]+/g, " ").trim()

const asVNode = (value: unknown): VNode | undefined => {
  if (typeof value !== "object" || value === null || !("kind" in value)) return undefined
  const kind: unknown = value.kind
  if (kind !== "text" && kind !== "element" && kind !== "fragment") return undefined
  return value as VNode
}
const childValues = (node: VNode): readonly unknown[] =>
  node.kind !== "text" && Array.isArray(node.children) ? node.children : []

const rawTextOf = (node: VNode): string => {
  if (node.kind === "text") return typeof node.text === "string" ? node.text : ""
  return childValues(node)
    .map((child) => {
      const nested = asVNode(child)
      return nested === undefined ? "" : rawTextOf(nested)
    })
    .join("")
}

export const elementText = (node: VNode): string => normalizeText(rawTextOf(node))

const matchesPattern = (normalized: string, pattern: string | RegExp): boolean => {
  if (typeof pattern === "string") return normalized === pattern
  if (pattern.global || pattern.sticky) pattern.lastIndex = 0
  return pattern.test(normalized)
}

const matchesLocator = (node: VNode, locator: Locator): boolean => {
  if (node.kind !== "element") return false
  if (locator.kind === "tag") return node.type === locator.tag
  return matchesPattern(elementText(node), locator.pattern)
}

export const queryAll = (root: unknown, locator: Locator): VNode[] => {
  const out: VNode[] = []
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    const node = asVNode(value)
    if (node === undefined) return
    if (matchesLocator(node, locator)) out.push(node)
    for (const child of childValues(node)) visit(child)
  }
  visit(root)
  return out
}
