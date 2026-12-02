import type { AnyTimeline, FrameSample, Snapshot } from "../index.ts"

export interface FrameSize {
  readonly width: number
  readonly height: number
}

/** What a renderer hands to sinks. CanvasKit-in-Node will produce `rgba`; browser renderers produce `canvas`. */
export type RenderedFrame =
  | { readonly kind: "canvas"; readonly canvas: HTMLCanvasElement | OffscreenCanvas }
  | { readonly kind: "rgba"; readonly data: Uint8Array; readonly width: number; readonly height: number }

export interface RenderSurface {
  /** Draw one frame's view node. Resolves when every pixel of that frame is final (fonts, images, paint). */
  readonly draw: (node: unknown, sample: FrameSample) => Promise<RenderedFrame>
  readonly dispose: () => void
}

export interface Renderer {
  readonly id: string // "html-canvas"; later "canvaskit"
  readonly open: (size: FrameSize) => Promise<RenderSurface>
}

export interface VideoSink {
  readonly add: (frame: RenderedFrame, timestamp: number, duration: number) => Promise<void> // seconds
  readonly finish: () => Promise<void>
  readonly cancel: () => Promise<void>
}

export type VideoCodec = "avc" | "vp9" | "av1"

export interface EncodeSettings {
  readonly codec: VideoCodec // default "avc"
  readonly bitrate: number // bits/s; default 8_000_000
  readonly container: "mp4" | "webm" // default "mp4"; webm only with vp9/av1
}

export const defaultEncodeSettings: EncodeSettings = {
  codec: "avc",
  bitrate: 8_000_000,
  container: "mp4",
}

export interface ExportOptions {
  readonly snapshot: Snapshot<AnyTimeline>
  readonly renderer: Renderer
  readonly sink?: VideoSink | undefined // exportVideo requires it; exportToBuffer builds one
  readonly from?: number | undefined // default 0
  readonly to?: number | undefined // exclusive; default duration
  readonly signal?: AbortSignal | undefined
  readonly onFrame?: ((sample: FrameSample, index: number, total: number) => void | Promise<void>) | undefined // may throw to abort (hash checks)
}

export interface ExportReport {
  readonly frames: number
  readonly hashes: ReadonlyArray<string>
  readonly renderer: string
  readonly codec: VideoCodec
}
