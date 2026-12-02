import {
  Mp4OutputFormat,
  Output,
  StreamTarget,
  VideoSample,
  VideoSampleSource,
  WebMOutputFormat,
  canEncodeVideo,
} from "mediabunny"
import type { StreamTargetChunk } from "mediabunny"
import { ExportUnsupported } from "./errors.ts"
import { defaultEncodeSettings } from "./types.ts"
import type { EncodeSettings, FrameSize, RenderedFrame, VideoSink } from "./types.ts"

const toVideoSample = (frame: RenderedFrame, timestamp: number, duration: number): VideoSample => {
  if (frame.kind === "canvas") {
    return new VideoSample(frame.canvas, { timestamp, duration })
  }
  return new VideoSample(frame.data, {
    format: "RGBA",
    codedWidth: frame.width,
    codedHeight: frame.height,
    timestamp,
    duration,
  })
}

/** Mediabunny Output + VideoSampleSource. `write` receives every chunk with its byte position (positions may repeat/go back: the muxer patches headers). */
export const mediabunnySink = async (options: {
  readonly size: FrameSize
  readonly frameRate: number
  readonly settings?: Partial<EncodeSettings> | undefined
  readonly write: (chunk: Uint8Array, position: number) => void | Promise<void>
}): Promise<VideoSink> => {
  const settings: EncodeSettings = { ...defaultEncodeSettings, ...options.settings }
  const { width, height } = options.size
  if (settings.container === "webm" && settings.codec === "avc") {
    throw new ExportUnsupported({
      message: `container "webm" does not support codec "avc" at ${String(width)}x${String(height)}`,
    })
  }
  const supported = await canEncodeVideo(settings.codec, {
    width,
    height,
    bitrate: settings.bitrate,
    frameRate: options.frameRate,
  })
  if (!supported) {
    throw new ExportUnsupported({
      message: `codec "${settings.codec}" is not supported at ${String(width)}x${String(height)}`,
    })
  }
  const format = settings.container === "webm" ? new WebMOutputFormat() : new Mp4OutputFormat()
  const writable = new WritableStream<StreamTargetChunk>({
    write: (chunk) => options.write(chunk.data, chunk.position),
  })
  const output = new Output({ format, target: new StreamTarget(writable) })
  const source = new VideoSampleSource({ codec: settings.codec, bitrate: settings.bitrate })
  output.addVideoTrack(source, { frameRate: options.frameRate })
  await output.start()
  let settled = false
  return {
    add: async (frame, timestamp, duration) => {
      const sample = toVideoSample(frame, timestamp, duration)
      try {
        await source.add(sample)
      } finally {
        sample.close()
      }
    },
    finish: async () => {
      if (settled) return
      settled = true
      await output.finalize()
    },
    cancel: async () => {
      if (settled) return
      settled = true
      await output.cancel()
    },
  }
}
