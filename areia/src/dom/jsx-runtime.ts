import { Fragment } from "./vnode.ts";
import type { VNode } from "./vnode.ts";

export { Fragment };

type Component = (props: Record<string, unknown>) => unknown;

function isVNode(value: unknown): value is VNode {
  if (typeof value !== "object" || value === null) return false;
  if (!("kind" in value)) return false;
  const kind: unknown = value.kind;
  return kind === "element" || kind === "text" || kind === "fragment";
}

function pushChild(out: VNode[], child: unknown): void {
  if (child === null || child === undefined || typeof child === "boolean") return;
  if (typeof child === "string" || typeof child === "number") {
    out.push({ kind: "text", text: String(child) });
    return;
  }
  if (Array.isArray(child)) {
    for (const item of child) pushChild(out, item);
    return;
  }
  if (typeof child === "function") {
    pushChild(out, (child as Component)({ children: [] }));
    return;
  }
  if (isVNode(child)) {
    out.push(child);
    return;
  }
}

function normalizeChildren(children: unknown): VNode[] {
  const out: VNode[] = [];
  pushChild(out, children);
  return out;
}

function normalizeResult(result: unknown): VNode {
  if (Array.isArray(result)) {
    return { kind: "fragment", children: normalizeChildren(result) };
  }
  const children = normalizeChildren(result);
  if (children.length === 1) {
    const only = children[0] as VNode;
    return only;
  }
  return { kind: "fragment", children };
}

export function jsx(type: unknown, props?: Record<string, unknown> | null, _key?: unknown): VNode {
  const { children, key: _ignored, ...rest } = props ?? {};
  void _ignored;
  void _key;
  const normalized = normalizeChildren(children);
  if (type === Fragment) {
    return { kind: "fragment", children: normalized };
  }
  if (typeof type === "function") {
    const result = (type as Component)({ ...rest, children: normalized });
    return normalizeResult(result);
  }
  return { kind: "element", type: String(type), props: rest, children: normalized };
}

export function jsxs(type: unknown, props?: Record<string, unknown> | null, key?: unknown): VNode {
  return jsx(type, props, key);
}

export namespace JSX {
  export type Element = VNode;
  export interface ElementProps {
    readonly [key: string]: unknown;
  }
  export interface IntrinsicElements {
    [tag: string]: ElementProps;
  }
}
