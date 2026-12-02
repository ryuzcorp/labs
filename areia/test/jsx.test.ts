import { describe, expect, test } from "bun:test";
import type { VNode } from "../src/dom/vnode.ts";
import { Fragment, jsx, jsxs } from "../src/dom/jsx-runtime.ts";
import { jsxDEV } from "../src/dom/jsx-dev-runtime.ts";
import { mount, mountVNode } from "../src/dom/mount.ts";

function container(): HTMLDivElement {
  const root = document.createElement("div");
  document.body.appendChild(root);
  return root;
}

describe("jsx", () => {
  test("element with a text child", () => {
    const root = container();
    mountVNode(jsx("div", { children: "hello" }), root);
    const div = root.querySelector("div");
    expect(div).not.toBeNull();
    expect(div?.textContent).toBe("hello");
    root.remove();
  });

  test("fragment of two elements", () => {
    const root = container();
    mountVNode(
      jsx(Fragment, {
        children: [jsx("span", { children: "a" }), jsx("span", { children: "b" })],
      }),
      root,
    );
    expect(root.querySelectorAll("span")).toHaveLength(2);
    expect(root.textContent).toBe("ab");
    root.remove();
  });

  test("function component receives props.children", () => {
    const root = container();
    const Wrap = (props: { children: VNode[] }): VNode => jsx("section", { children: props.children });
    mountVNode(jsxs(Wrap, { children: jsx("b", { children: "x" }) }), root);
    const section = root.querySelector("section");
    expect(section).not.toBeNull();
    expect(section?.querySelector("b")?.textContent).toBe("x");
    root.remove();
  });

  test("markup-looking text stays a text node", () => {
    const root = container();
    mountVNode(jsx("div", { children: "<b>nope</b>" }), root);
    expect(root.querySelector("b")).toBeNull();
    expect(root.querySelector("div")?.textContent).toBe("<b>nope</b>");
    root.remove();
  });

  test("class and style strings from a spread object land as attributes", () => {
    const root = container();
    const attrs: Record<string, unknown> = { class: "x1", style: "opacity:0.5" };
    mountVNode(jsx("div", { ...attrs, children: "styled" }), root);
    const div = root.querySelector("div");
    expect(div?.className).toContain("x1");
    expect(div?.getAttribute("style")).toContain("opacity:0.5");
    root.remove();
  });

  test("component returning null renders nothing", () => {
    const root = container();
    const Nothing = (): null => null;
    mountVNode(jsx("div", { children: jsx(Nothing, {}) }), root);
    expect(root.querySelector("div")?.childNodes).toHaveLength(0);
    mountVNode(jsx(Nothing, {}), root);
    expect(root.textContent).toBe("");
    root.remove();
  });

  test("jsxDEV matches jsx", () => {
    const root = container();
    mountVNode(jsxDEV("p", { children: "dev" }, undefined, false, undefined, undefined), root);
    expect(root.querySelector("p")?.textContent).toBe("dev");
    root.remove();
  });
});

describe("mount", () => {
  test("replaces previous content", () => {
    const root = container();
    mount(root, jsx("p", { children: "one" }));
    expect(root.textContent).toBe("one");
    mount(root, jsx("p", { children: "two" }));
    expect(root.textContent).toBe("two");
    expect(root.querySelectorAll("p")).toHaveLength(1);
    root.remove();
  });

  test("null and undefined mount nothing", () => {
    const root = container();
    mount(root, jsx("span", { children: "x" }));
    mount(root, null);
    expect(root.textContent).toBe("");
    mount(root, undefined);
    expect(root.textContent).toBe("");
    root.remove();
  });

  test("rejects non-vnode objects", () => {
    const root = container();
    expect(() => mount(root, { kind: "bogus" })).toThrow(TypeError);
    expect(() => mount(root, 42 as unknown as null)).not.toThrow();
    expect(root.textContent).toBe("42");
    root.remove();
  });
});
