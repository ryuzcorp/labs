export const Fragment: unique symbol = Symbol.for("areia.fragment");

export type VNode =
  | {
      readonly kind: "element";
      readonly type: string;
      readonly props: Readonly<Record<string, unknown>>;
      readonly children: readonly VNode[];
    }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "fragment"; readonly children: readonly VNode[] };
