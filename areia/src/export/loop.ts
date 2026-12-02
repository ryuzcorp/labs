import { Video } from "areia"
import type { AnyTimeline, FrameSample, Snapshot } from "areia"
import { FrameOutOfRange } from "../errors.ts"
import { ExportAborted, ExportUnsupported, RenderFailed } from "./errors.ts"
import { mediabunnySink } from "./sink.ts"
import { defaultEncodeSettings } from "./types.ts"
import type {
  EncodeSettings,
  ExportOptions,
  ExportReport,
  RenderedFrame,
  Renderer,
  VideoSink,
} from "./types.ts"

const messageOf = (error: unknown): string => {
  if (error instanceof Error && error.message.length > 0) return error.message
  try {
    const text = String(error)
    return text.length > 0 ? text : "unknown error"
  } catch {
    return "unknown error"
  }
}

const cancelSink = async (sink: VideoSink): Promise<void> => {
  try {
    await sink.cancel()
  } catch {
    // Preserve the original failure; a broken sink must not mask it.
  }
}


export const exportVideo = async (
  options: ExportOptions & { readonly sink: VideoSink },
): Promise<ExportReport> => {
  const { snapshot, renderer, sink, signal } = options
  const duration = snapshot.timeline.duration
  const frameRate = snapshot.timeline.frameRate
  const from = options.from ?? 0
  const to = options.to ?? duration
  const total = to - from
  const size = snapshot.timeline.resolution
  const surface = await renderer.open(size)
  try {
    const hashes: string[] = []
    for (let frame = from; frame < to; frame++) {
      if (signal?.aborted === true) {
        await cancelSink(sink)
        throw new ExportAborted({ message: `export aborted before frame ${String(frame)}` })
      }
      let node: unknown
      let sample: FrameSample
      try {
        const rendered = Video.render(snapshot, frame)
        if (rendered instanceof FrameOutOfRange) {
          throw new RenderFailed({
            message: `frame ${String(frame)} is out of range [0, ${String(duration)})`,
            frame,
          })
        }
        node = rendered.node
        sample = rendered.sample
      } catch (error) {
        await cancelSink(sink)
        if (error instanceof RenderFailed) throw error
        throw new RenderFailed({ message: `render failed at frame ${String(frame)}: ${messageOf(error)}`, frame })
      }
      let drawn: RenderedFrame
      try {
        drawn = await surface.draw(node, sample)
      } catch (error) {
        await cancelSink(sink)
        if (error instanceof ExportAborted || error instanceof ExportUnsupported) throw error
        throw new RenderFailed({
          message: `renderer "${renderer.id}" failed at frame ${String(frame)}: ${messageOf(error)}`,
          frame,
        })
      }
      if (options.onFrame !== undefined) {
        try {
          await options.onFrame(sample, frame - from, total)
        } catch (error) {
          await cancelSink(sink)
          throw error
        }
      }
      try {
        await sink.add(drawn, (frame - from) / frameRate, 1 / frameRate)
      } catch (error) {
        await cancelSink(sink)
        throw error
      }
      hashes.push(sample.hash)
    }
    await sink.finish()
    return { frames: total, hashes, renderer: renderer.id, codec: defaultEncodeSettings.codec }
  } finally {
    surface.dispose()
  }
}

export const exportToBuffer = async (
  options: ExportOptions & { readonly settings?: Partial<EncodeSettings> | undefined },
): Promise<{ readonly bytes: Uint8Array; readonly report: ExportReport; readonly mimeType: string }> => {
  const settings: EncodeSettings = { ...defaultEncodeSettings, ...options.settings }
  const size = options.snapshot.timeline.resolution
  const frameRate = options.snapshot.timeline.frameRate
  let storage = new Uint8Array(1 << 20)
  let length = 0
  const write = (chunk: Uint8Array, position: number): void => {
    const end = position + chunk.length
    if (end > storage.length) {
      let capacity = storage.length
      while (capacity < end) capacity *= 2
      const grown = new Uint8Array(capacity)
      grown.set(storage.subarray(0, length), 0)
      storage = grown
    }
    storage.set(chunk, position)
    if (end > length) length = end
  }
  const sink = await mediabunnySink({ size, frameRate, settings, write })
  const report = await exportVideo({ ...options, sink })
  return {
    bytes: storage.slice(0, length),
    report: { ...report, codec: settings.codec },
    mimeType: settings.container === "webm" ? "video/webm" : "video/mp4",
  }
}

interface ConvertibleCanvas {
  readonly convertToBlob?: ((options?: ImageEncodeOptions) => Promise<Blob>) | undefined
  readonly toBlob?:
    | ((callback: (blob: Blob | null) => void, type?: string, quality?: number) => void)
    | undefined
}

const canvasToPng = async (canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Uint8Array> => {
  const convertible = canvas as unknown as ConvertibleCanvas
  if (typeof convertible.convertToBlob === "function") {
    const blob = await convertible.convertToBlob({ type: "image/png" })
    return new Uint8Array(await blob.arrayBuffer())
  }
  if (typeof convertible.toBlob === "function") {
    const { promise, resolve, reject } = Promise.withResolvers<Blob | null>()
    try {
      convertible.toBlob?.((result) => resolve(result), "image/png")
    } catch (error) {
      reject(error)
    }
    const blob = await promise
    if (blob === null) {
      throw new ExportUnsupported({ message: "canvas PNG conversion returned no data" })
    }
    return new Uint8Array(await blob.arrayBuffer())
  }
  throw new ExportUnsupported({ message: "canvas PNG conversion is unavailable in this environment" })
}

/** Render one frame and return its pixels as PNG bytes (canvas: convertToBlob/toBlob; rgba: via OffscreenCanvas when available, else ExportUnsupported). */
export const renderStill = async (options: {
  readonly snapshot: Snapshot<AnyTimeline>
  readonly renderer: Renderer
  readonly frame: number
}): Promise<Uint8Array> => {
  const { snapshot, renderer, frame } = options
  const size = snapshot.timeline.resolution
  const surface = await renderer.open(size)
  try {
    const rendered = Video.render(snapshot, frame)
    if (rendered instanceof FrameOutOfRange) {
      throw new RenderFailed({
        message: `frame ${String(frame)} is out of range [0, ${String(snapshot.timeline.duration)})`,
        frame,
      })
    }
    let drawn: RenderedFrame
    try {
      drawn = await surface.draw(rendered.node, rendered.sample)
    } catch (error) {
      if (error instanceof ExportAborted || error instanceof ExportUnsupported) throw error
      throw new RenderFailed({
        message: `renderer "${renderer.id}" failed at frame ${String(frame)}: ${messageOf(error)}`,
        frame,
      })
    }
    if (drawn.kind === "canvas") {
      return canvasToPng(drawn.canvas)
    }
    if (typeof OffscreenCanvas === "undefined") {
      throw new ExportUnsupported({
        message: "renderStill for rgba frames needs OffscreenCanvas, which is unavailable in this environment",
      })
    }
    const canvas = new OffscreenCanvas(drawn.width, drawn.height)
    const ctx = canvas.getContext("2d")
    if (ctx === null) {
      throw new ExportUnsupported({ message: "2d canvas context is unavailable in this environment" })
    }
    const image = ctx.createImageData(drawn.width, drawn.height)
    image.data.set(drawn.data)
    ctx.putImageData(image, 0, 0)
    return canvasToPng(canvas)
  } finally {
    surface.dispose()
  }
}
