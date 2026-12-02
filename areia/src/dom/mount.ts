import type { VNode } from "./vnode.ts";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const SVG_TAGS: Record<string, true> = {
  svg: true,
  path: true,
  g: true,
  circle: true,
  rect: true,
  line: true,
  polyline: true,
  polygon: true,
  text: true,
  tspan: true,
  defs: true,
  use: true,
  symbol: true,
  clipPath: true,
};

const KNOWN_EVENTS: Record<string, true> = { click: true, input: true };

function applyAttributes(element: Element, props: Readonly<Record<string, unknown>>): void {
  const classes: string[] = [];
  const classValue: unknown = props["class"];
  const classNameValue: unknown = props["className"];
  if (typeof classValue === "string" && classValue.length > 0) classes.push(classValue);
  if (typeof classNameValue === "string" && classNameValue.length > 0) classes.push(classNameValue);
  if (classes.length > 0) {
    const joined = classes.join(" ");
    element.setAttribute("class", joined);
  }

  const style: unknown = props["style"];
  if (typeof style === "string") {
    element.setAttribute("style", style);
  } else if (typeof style === "object" && style !== null) {
    // HTMLElement and SVGElement both carry a CSSStyleDeclaration.
    const host: HTMLElement = element as HTMLElement;
    const declarations: Record<string, string> = host.style as unknown as Record<string, string>;
    const entries: Record<string, unknown> = style as Record<string, unknown>;
    for (const key of Object.keys(entries)) {
      const value: unknown = entries[key];
      if (value === null || value === undefined) continue;
      declarations[key] = String(value);
    }
  }

  for (const name of Object.keys(props)) {
    if (name === "class" || name === "className" || name === "style") continue;
    if (name === "children" || name === "key" || name === "dangerouslySetInnerHTML") continue;
    const value: unknown = props[name];
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === "function") {
      if (name.length > 2 && (name.startsWith("on") || name.startsWith("ON"))) {
        const event = name.slice(2).toLowerCase();
        if (KNOWN_EVENTS[event] === true) {
          element.addEventListener(event, value as EventListener);
        }
      }
      continue;
    }
    if (value === true) {
      element.setAttribute(name, "");
      continue;
    }
    element.setAttribute(name, String(value));
  }
}

function mountElement(
  type: string,
  props: Readonly<Record<string, unknown>>,
  children: readonly VNode[],
  parent: ParentNode,
): void {
  const element = SVG_TAGS[type] === true
    ? document.createElementNS(SVG_NAMESPACE, type)
    : document.createElement(type);
  applyAttributes(element, props);
  for (const child of children) mountVNode(child, element);
  parent.appendChild(element);
}

export function mountVNode(vnode: VNode, parent: ParentNode): void {
  switch (vnode.kind) {
    case "text": {
      parent.appendChild(document.createTextNode(vnode.text));
      return;
    }
    case "fragment": {
      for (const child of vnode.children) mountVNode(child, parent);
      return;
    }
    case "element": {
      mountElement(vnode.type, vnode.props, vnode.children, parent);
      return;
    }
  }
}

function isVNode(value: unknown): value is VNode {
  if (typeof value !== "object" || value === null) return false;
  if (!("kind" in value)) return false;
  const kind: unknown = value.kind;
  return kind === "element" || kind === "text" || kind === "fragment";
}

export function mount(container: ParentNode, node: unknown): void {
  container.replaceChildren();
  if (node === null || node === undefined || typeof node === "boolean") return;
  if (typeof node === "string" || typeof node === "number") {
    container.appendChild(document.createTextNode(String(node)));
    return;
  }
  if (isVNode(node)) {
    mountVNode(node, container);
    return;
  }
  throw new TypeError(`mount() expects a VNode or primitive, got ${typeof node}`);
}
