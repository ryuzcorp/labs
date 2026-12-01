declare module "__areia_view" {
  const view: {
    readonly composition: {
      readonly width: number;
      readonly height: number;
      readonly fps: number;
      readonly durationInFrames: number;
    };
    readonly mount: (stage: HTMLElement, frame: unknown) => void;
  };
  export default view;
}
