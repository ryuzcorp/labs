import { jsx } from "./jsx-runtime.ts";
import type { VNode } from "./vnode.ts";

export { Fragment } from "./jsx-runtime.ts";
export type { JSX } from "./jsx-runtime.ts";

export function jsxDEV(
  type: unknown,
  props?: Record<string, unknown> | null,
  key?: unknown,
  _isStatic?: boolean,
  _source?: unknown,
  _self?: unknown,
): VNode {
  void _isStatic;
  void _source;
  void _self;
  return jsx(type, props, key);
}
