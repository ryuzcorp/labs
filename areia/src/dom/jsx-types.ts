/* Strict closed JSX types for areia videos, adapted from ilha's jsx-types. No event props, no bindings, no ref. */
import type { VNode } from "./vnode.ts";

export type Child = VNode | string | number | boolean | null | undefined | readonly Child[];

export namespace JSX {
  export type Element = VNode;
  export type ElementType = string | ((props: never) => VNode | null);

  export interface ElementChildrenAttribute {
    children: unknown;
  }

  type Bindable<T> = T;

  type StyleValue =
    | string
    | Readonly<Record<string, string | number | null | undefined>>
    | null
    | undefined;

  /**
   * Props every JSX tag accepts without a hand-added declaration.
   * Components receive `key` through this interface, so you never add
   * `key` to your own prop types.
   */
  export interface IntrinsicAttributes {
    key?: string | number;
  }

  /** Scalar attribute value (booleans become presence/absence). */
  export type Attr = string | number | boolean | null | undefined;

  type AriaProps = Partial<Record<`aria-${string}`, Attr>>;

  type DataProps = Partial<Record<`data-${string}`, Attr>>;

  /** Shared HTML attributes. Prefer `class` / `for`; `className` / `htmlFor` also work. */
  type HTMLAttributes = AriaProps &
    DataProps & {
      children?: Child;
      key?: string | number;
      // Class / identity
      class?: Attr;
      className?: Attr;
      id?: Attr;
      style?: StyleValue;
      title?: Attr;
      lang?: Attr;
      dir?: Attr;
      hidden?: Attr;
      tabindex?: number | string | null | undefined;
      role?: Attr;
      slot?: Attr;
      part?: Attr;
      // Common misc
      accesskey?: Attr;
      contenteditable?: Attr;
      draggable?: Attr;
      spellcheck?: Attr;
      translate?: Attr;
      inert?: Attr;
      popover?: Attr;
      autofocus?: Attr;
    };

  type AnchorHTMLAttributes = HTMLAttributes & {
    href?: Attr;
    target?: Attr;
    rel?: Attr;
    download?: Attr;
    hreflang?: Attr;
    ping?: Attr;
    referrerpolicy?: Attr;
    type?: Attr;
  }

  type AreaHTMLAttributes = HTMLAttributes & {
    alt?: Attr;
    coords?: Attr;
    href?: Attr;
    hreflang?: Attr;
    // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- HTML area `shape` attribute
    shape?: Attr;
    target?: Attr;
    download?: Attr;
    rel?: Attr;
    referrerpolicy?: Attr;
  }

  type BaseHTMLAttributes = HTMLAttributes & {
    href?: Attr;
    target?: Attr;
  }

  type BodyHTMLAttributes = HTMLAttributes

  type ButtonHTMLAttributes = HTMLAttributes & {
    type?: "button" | "submit" | "reset" | string;
    value?: Bindable<string | number>;
    name?: Attr;
    disabled?: Attr;
    form?: Attr;
    formaction?: Attr;
    formenctype?: Attr;
    formmethod?: Attr;
    formnovalidate?: Attr;
    formtarget?: Attr;
  }

  type CanvasHTMLAttributes = HTMLAttributes & {
    width?: number | string;
    height?: number | string;
  }

  type DetailsHTMLAttributes = HTMLAttributes & {
    open?: Attr;
  }

  type DialogHTMLAttributes = HTMLAttributes & {
    open?: Attr;
  }

  type EmbedHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    type?: Attr;
    width?: number | string;
    height?: number | string;
  }

  type FieldsetHTMLAttributes = HTMLAttributes & {
    disabled?: Attr;
    form?: Attr;
    name?: Attr;
  }

  type FormHTMLAttributes = HTMLAttributes & {
    action?: Attr;
    method?: Attr;
    enctype?: Attr;
    target?: Attr;
    novalidate?: Attr;
    autocomplete?: Attr;
    name?: Attr;
    rel?: Attr;
  }

  type HtmlHTMLAttributes = HTMLAttributes & {
    xmlns?: Attr;
  }

  type IframeHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    srcdoc?: Attr;
    name?: Attr;
    width?: number | string;
    height?: number | string;
    allow?: Attr;
    allowfullscreen?: Attr;
    loading?: "eager" | "lazy" | string;
    referrerpolicy?: Attr;
    sandbox?: Attr;
  }

  type ImgHTMLAttributes = HTMLAttributes & {
    alt?: Attr;
    src?: Attr;
    srcset?: Attr;
    sizes?: Attr;
    width?: number | string;
    height?: number | string;
    loading?: "eager" | "lazy" | string;
    decoding?: "async" | "auto" | "sync" | string;
    crossorigin?: Attr;
    referrerpolicy?: Attr;
    usemap?: Attr;
  }

  type InputHTMLAttributes = HTMLAttributes & {
    type?: string;
    name?: Attr;
    value?: Bindable<string | number>;
    checked?: Bindable<boolean>;
    defaultValue?: string | number;
    defaultChecked?: boolean;
    placeholder?: Attr;
    required?: Attr;
    disabled?: Attr;
    readOnly?: Attr;
    readonly?: Attr;
    multiple?: Attr;
    min?: number | string;
    max?: number | string;
    minlength?: number | string;
    maxlength?: number | string;
    step?: number | string;
    pattern?: Attr;
    list?: Attr;
    size?: number | string;
    accept?: Attr;
    autocomplete?: Attr;
    capture?: Attr;
    form?: Attr;
    formaction?: Attr;
    formenctype?: Attr;
    formmethod?: Attr;
    formnovalidate?: Attr;
    formtarget?: Attr;
  }

  type LabelHTMLAttributes = HTMLAttributes & {
    for?: Attr;
    htmlFor?: Attr;
    form?: Attr;
  }

  type LiHTMLAttributes = HTMLAttributes & {
    value?: number | string;
  }

  type LinkHTMLAttributes = HTMLAttributes & {
    href?: Attr;
    rel?: Attr;
    type?: Attr;
    as?: Attr;
    media?: Attr;
    sizes?: Attr;
    crossorigin?: Attr;
    integrity?: Attr;
    referrerpolicy?: Attr;
    imagesrcset?: Attr;
    imagesizes?: Attr;
    disabled?: Attr;
  }

  type MapHTMLAttributes = HTMLAttributes & {
    name?: Attr;
  }

  type MetaHTMLAttributes = HTMLAttributes & {
    charset?: Attr;
    content?: Attr;
    httpEquiv?: Attr;
    "http-equiv"?: Attr;
    name?: Attr;
    media?: Attr;
  }

  type MeterHTMLAttributes = HTMLAttributes & {
    value?: number | string;
    min?: number | string;
    max?: number | string;
    low?: number | string;
    high?: number | string;
    optimum?: number | string;
  }

  type ObjectHTMLAttributes = HTMLAttributes & {
    data?: Attr;
    type?: Attr;
    name?: Attr;
    width?: number | string;
    height?: number | string;
    form?: Attr;
  }

  type OlHTMLAttributes = HTMLAttributes & {
    reversed?: Attr;
    start?: number | string;
    type?: Attr;
  }

  type OptgroupHTMLAttributes = HTMLAttributes & {
    disabled?: Attr;
    label?: Attr;
  }

  type OptionHTMLAttributes = HTMLAttributes & {
    disabled?: Attr;
    label?: Attr;
    selected?: Bindable<boolean>;
    value?: string | number;
  }

  type OutputHTMLAttributes = HTMLAttributes & {
    for?: Attr;
    htmlFor?: Attr;
    form?: Attr;
    name?: Attr;
  }

  type ProgressHTMLAttributes = HTMLAttributes & {
    value?: number | string;
    max?: number | string;
  }

  type QuoteHTMLAttributes = HTMLAttributes & {
    cite?: Attr;
  }

  type ScriptHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    type?: Attr;
    async?: Attr;
    defer?: Attr;
    crossorigin?: Attr;
    integrity?: Attr;
    nomodule?: Attr;
    referrerpolicy?: Attr;
  }

  type SelectHTMLAttributes = HTMLAttributes & {
    name?: Attr;
    value?: Bindable<string | number>;
    required?: Attr;
    disabled?: Attr;
    multiple?: Attr;
    size?: number | string;
    autocomplete?: Attr;
    form?: Attr;
  }

  type SourceHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    srcset?: Attr;
    sizes?: Attr;
    media?: Attr;
    type?: Attr;
    width?: number | string;
    height?: number | string;
  }

  type StyleHTMLAttributes = HTMLAttributes & {
    media?: Attr;
    type?: Attr;
    blocked?: Attr;
  }

  type TableHTMLAttributes = HTMLAttributes & {
    width?: number | string;
  }

  type TdHTMLAttributes = HTMLAttributes & {
    colspan?: number | string;
    rowspan?: number | string;
    headers?: Attr;
  }

  type TextareaHTMLAttributes = HTMLAttributes & {
    name?: Attr;
    value?: Bindable<string>;
    placeholder?: Attr;
    required?: Attr;
    disabled?: Attr;
    readOnly?: Attr;
    readonly?: Attr;
    rows?: number | string;
    cols?: number | string;
    maxlength?: number | string;
    minlength?: number | string;
    wrap?: Attr;
    autocomplete?: Attr;
    form?: Attr;
  }

  type ThHTMLAttributes = HTMLAttributes & {
    colspan?: number | string;
    rowspan?: number | string;
    headers?: Attr;
    scope?: Attr;
    abbr?: Attr;
  }

  type TimeHTMLAttributes = HTMLAttributes & {
    datetime?: Attr;
  }

  type TrackHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    kind?: Attr;
    label?: Attr;
    srclang?: Attr;
    default?: Attr;
  }

  type VideoHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    poster?: Attr;
    width?: number | string;
    height?: number | string;
    autoplay?: Attr;
    controls?: Attr;
    loop?: Attr;
    muted?: Attr;
    playsinline?: Attr;
    preload?: Attr;
    crossorigin?: Attr;
  }

  type AudioHTMLAttributes = HTMLAttributes & {
    src?: Attr;
    autoplay?: Attr;
    controls?: Attr;
    loop?: Attr;
    muted?: Attr;
    preload?: Attr;
    crossorigin?: Attr;
  }

  type SVGAttributes = HTMLAttributes & {
    viewBox?: Attr;
    xmlns?: Attr;
    fill?: Attr;
    stroke?: Attr;
    width?: number | string;
    height?: number | string;
    d?: Attr;
    cx?: number | string;
    cy?: number | string;
    r?: number | string;
    x?: number | string;
    y?: number | string;
    x1?: number | string;
    y1?: number | string;
    x2?: number | string;
    y2?: number | string;
    points?: Attr;
    transform?: Attr;
    opacity?: number | string;
    "stroke-width"?: number | string;
    "stroke-linecap"?: Attr;
    "stroke-linejoin"?: Attr;
    "fill-rule"?: Attr;
    "clip-rule"?: Attr;
    "fill-opacity"?: number | string;
    "stroke-opacity"?: number | string;
    "font-size"?: number | string;
    "font-family"?: Attr;
    "text-anchor"?: Attr;
    "dominant-baseline"?: Attr;
    preserveAspectRatio?: Attr;
    gradientUnits?: Attr;
    offset?: Attr;
  }

  export interface IntrinsicElements {
    // Document
    html: HtmlHTMLAttributes;
    head: HTMLAttributes;
    body: BodyHTMLAttributes;
    title: HTMLAttributes;
    meta: MetaHTMLAttributes;
    link: LinkHTMLAttributes;
    style: StyleHTMLAttributes;
    script: ScriptHTMLAttributes;
    noscript: HTMLAttributes;
    base: BaseHTMLAttributes;

    // Sections
    div: HTMLAttributes;
    span: HTMLAttributes;
    p: HTMLAttributes;
    a: AnchorHTMLAttributes;
    area: AreaHTMLAttributes;
    article: HTMLAttributes;
    aside: HTMLAttributes;
    header: HTMLAttributes;
    footer: HTMLAttributes;
    main: HTMLAttributes;
    nav: HTMLAttributes;
    section: HTMLAttributes;
    address: HTMLAttributes;
    search: HTMLAttributes;
    h1: HTMLAttributes;
    h2: HTMLAttributes;
    h3: HTMLAttributes;
    h4: HTMLAttributes;
    h5: HTMLAttributes;
    h6: HTMLAttributes;
    hgroup: HTMLAttributes;

    // Text
    blockquote: QuoteHTMLAttributes;
    q: QuoteHTMLAttributes;
    cite: HTMLAttributes;
    code: HTMLAttributes;
    pre: HTMLAttributes;
    kbd: HTMLAttributes;
    samp: HTMLAttributes;
    var: HTMLAttributes;
    mark: HTMLAttributes;
    small: HTMLAttributes;
    strong: HTMLAttributes;
    em: HTMLAttributes;
    b: HTMLAttributes;
    i: HTMLAttributes;
    u: HTMLAttributes;
    s: HTMLAttributes;
    sub: HTMLAttributes;
    sup: HTMLAttributes;
    abbr: HTMLAttributes & { title?: Attr };
    dfn: HTMLAttributes;
    time: TimeHTMLAttributes;
    data: HTMLAttributes & { value?: string | number };
    br: HTMLAttributes;
    wbr: HTMLAttributes;
    hr: HTMLAttributes;

    // Lists
    ul: HTMLAttributes;
    ol: OlHTMLAttributes;
    li: LiHTMLAttributes;
    dl: HTMLAttributes;
    dt: HTMLAttributes;
    dd: HTMLAttributes;
    menu: HTMLAttributes;

    // Tables
    table: TableHTMLAttributes;
    caption: HTMLAttributes;
    thead: HTMLAttributes;
    tbody: HTMLAttributes;
    tfoot: HTMLAttributes;
    tr: HTMLAttributes;
    th: ThHTMLAttributes;
    td: TdHTMLAttributes;
    col: HTMLAttributes & { span?: number | string };
    colgroup: HTMLAttributes & { span?: number | string };

    // Forms
    form: FormHTMLAttributes;
    label: LabelHTMLAttributes;
    input: InputHTMLAttributes;
    button: ButtonHTMLAttributes;
    select: SelectHTMLAttributes;
    option: OptionHTMLAttributes;
    optgroup: OptgroupHTMLAttributes;
    textarea: TextareaHTMLAttributes;
    fieldset: FieldsetHTMLAttributes;
    legend: HTMLAttributes;
    datalist: HTMLAttributes;
    output: OutputHTMLAttributes;
    progress: ProgressHTMLAttributes;
    meter: MeterHTMLAttributes;

    // Media
    img: ImgHTMLAttributes;
    picture: HTMLAttributes;
    source: SourceHTMLAttributes;
    video: VideoHTMLAttributes;
    audio: AudioHTMLAttributes;
    track: TrackHTMLAttributes;
    map: MapHTMLAttributes;
    canvas: CanvasHTMLAttributes;
    figure: HTMLAttributes;
    figcaption: HTMLAttributes;

    // Embedded
    iframe: IframeHTMLAttributes;
    embed: EmbedHTMLAttributes;
    object: ObjectHTMLAttributes;
    param: HTMLAttributes & { name?: Attr; value?: Attr };

    // Interactive
    details: DetailsHTMLAttributes;
    summary: HTMLAttributes;
    dialog: DialogHTMLAttributes;
    slot: HTMLAttributes & { name?: Attr };
    template: HTMLAttributes;

    // SVG (common roots / shapes)
    svg: SVGAttributes;
    path: SVGAttributes;
    circle: SVGAttributes;
    ellipse: SVGAttributes;
    rect: SVGAttributes;
    line: SVGAttributes;
    polyline: SVGAttributes;
    polygon: SVGAttributes;
    g: SVGAttributes;
    defs: SVGAttributes;
    use: SVGAttributes & { href?: Attr };
    foreignObject: SVGAttributes;
    symbol: SVGAttributes;
    text: SVGAttributes;
    tspan: SVGAttributes;
    clipPath: SVGAttributes;
    mask: SVGAttributes;
    linearGradient: SVGAttributes;
    radialGradient: SVGAttributes;
    stop: SVGAttributes & {
      offset?: Attr;
      "stop-color"?: Attr;
      "stop-opacity"?: Attr;
    };
  }
}
