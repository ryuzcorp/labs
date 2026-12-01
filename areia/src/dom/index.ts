import { mountVNode } from "./mount.ts";
import { Fragment } from "./vnode.ts";
import type { VNode } from "./vnode.ts";
import type { Track } from "../track.ts";

export { Fragment, mountVNode };
export type { VNode };

export interface Composition<Props, Input, Tracks extends Record<string, Track>, Frame, E = never, R = never> {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
  readonly tracks: Tracks;
  readonly sampleFrame: (ctx: {
    readonly frame: number;
    readonly input: Input;
    readonly tracks: { readonly [K in keyof Tracks]: number };
  }) => Frame;
  readonly ["~props"]?: Props;
  readonly ["~error"]?: E;
  readonly ["~requirements"]?: R;
}

export type FrameOf<C> = C extends { readonly sampleFrame: (...args: never) => infer F } ? F : unknown;
export interface DomView<C> {
  readonly composition: C;
  readonly render: (frame: FrameOf<C>) => VNode;
  readonly mount: (container: ParentNode, frame: FrameOf<C>) => void;
}

export function defineDomView<Props, Input, Tracks extends Record<string, Track>, Frame, E, R>(
  composition: Composition<Props, Input, Tracks, Frame, E, R>,
  render: (frame: Frame) => VNode,
): DomView<Composition<Props, Input, Tracks, Frame, E, R>> {
  return {
    composition,
    render,
    mount: (container: ParentNode, frame: Frame): void => {
      container.replaceChildren();
      mountVNode(render(frame), container);
    },
  };
}
