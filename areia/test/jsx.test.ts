import { describe, expect, test } from "bun:test";
import { defineDomView } from "../src/dom/index.ts";
import type { VNode } from "../src/dom/index.ts";
import { Fragment, jsx, jsxs } from "../src/dom/jsx-runtime.ts";
import { mountVNode } from "../src/dom/mount.ts";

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
});

describe("defineDomView", () => {
  test("mount writes the frame string and replaces it on the next mount", () => {
    const composition = {
      id: "test",
      width: 2,
      height: 2,
      fps: 1,
      durationInFrames: 2,
      tracks: {},
      sampleFrame: (): { label: string } => ({ label: "" }),
    } as never;
    const view = defineDomView(composition, (frame: { label: string }): VNode => jsx("p", { children: frame.label }));
    const root = container();
    view.mount(root, { label: "one" });
    expect(root.textContent).toBe("one");
    view.mount(root, { label: "two" });
    expect(root.textContent).toBe("two");
    expect(root.querySelectorAll("p")).toHaveLength(1);
    root.remove();
  });
});
