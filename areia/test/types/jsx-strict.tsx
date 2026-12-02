/** @jsxImportSource areia/dom */
import * as stylex from "@stylexjs/stylex";
import type { VNode } from "../../src/dom/vnode.ts";

const styles = stylex.create({
  card: { opacity: 1, color: "red" },
});

// Positives: stylex spread, aria/data attributes, numeric dimensions.
export function positives(): VNode {
  return (
    <div {...stylex.attrs(styles.card)} aria-label="card" data-index={3}>
      <img {...stylex.attrs(styles.card)} src="a.png" alt="a" width={640} />
      <svg viewBox="0 0 100 100" width={100} preserveAspectRatio="xMidYMid meet">
        <circle cx={50} cy={50} r={10} fill-opacity={0.5} stroke-opacity={1} />
      </svg>
      <span class="a" className="b" style={{ opacity: 0.5, marginTop: 4 }}>
        text
      </span>
    </div>
  );
}

// @ts-expect-error unknown tags are rejected by the closed IntrinsicElements
export const badTag = <foo>nope</foo>;

// @ts-expect-error img has no srcx attribute
export const badAttr = <img srcx="a.png" />;

// @ts-expect-error event props were removed
export const badEvent = <div onclick={() => {}}>x</div>;

// @ts-expect-error ref was removed
export const badRef = <div ref={() => {}}>x</div>;

// @ts-expect-error r must be a scalar, not an object
export const badSvg = <circle r={{}} />;

function Needs(props: { title: string }): VNode {
  return <h1>{props.title}</h1>;
}

// @ts-expect-error component given a wrong prop
export const badComponent = <Needs subtitle="nope" />;
