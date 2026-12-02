import { mount } from "../dom/index.ts"
import { ExportUnsupported, RenderFailed } from "../export/errors.ts"
import type { FrameSize, RenderedFrame, Renderer, RenderSurface } from "../export/types.ts"

// Runtime globals differ by host (browser, Bun, happy-dom); read the host surface once, defensively.
const hostGlobals = globalThis as unknown as Record<string, unknown>

/** HTML-in-Canvas (`drawElementImage`, Chrome 157+, on by default) is available. */
export const supportsHtmlCanvas = (): boolean => {
  const ctor = hostGlobals["CanvasRenderingContext2D"]
  if (typeof ctor !== "function") return false
  const proto: unknown = (ctor as (...args: never[]) => unknown).prototype
  if (typeof proto !== "object" || proto === null) return false
  return "drawElementImage" in proto
}

interface PaintCanvas extends HTMLCanvasElement {
  readonly requestPaint: () => void
  onpaint: ((event: Event) => void) | null
}

interface PaintContext extends CanvasRenderingContext2D {
  readonly reset: () => void
  readonly drawElementImage: (element: Element, dx: number, dy: number) => void
}

const injectedCss = new WeakMap<Document, Set<string>>()

const injectCss = (doc: Document, css: readonly string[]): void => {
  let seen = injectedCss.get(doc)
  if (seen === undefined) {
    seen = new Set<string>()
    injectedCss.set(doc, seen)
  }
  const parent = doc.head ?? doc.documentElement
  for (const text of css) {
    if (seen.has(text)) continue
    seen.add(text)
    const style = doc.createElement("style")
    style.setAttribute("data-areia-css", "")
    style.textContent = text
    parent.appendChild(style)
  }
}

const PAINT_TIMEOUT_MS = 10_000

export const htmlCanvas = (options?: {
  readonly host?: HTMLElement | undefined
  readonly css?: readonly string[] | undefined
}): Renderer => ({
  id: "html-canvas",
  open: async (size: FrameSize): Promise<RenderSurface> => {
    if (!supportsHtmlCanvas()) {
      throw new ExportUnsupported({
        message: 'html-canvas renderer needs drawElementImage (Chrome 157+ with HTML-in-Canvas); the frozen bundle passes the StyleX CSS through normal <link>s instead',
      })
    }
    const fallback: unknown = hostGlobals["document"]
    // Trust the host DOM once spotted: a document quacks via createElement.
    const hostDocument: Document | undefined =
      typeof fallback === "object" && fallback !== null && "createElement" in fallback
        ? (fallback as Document)
        : undefined
    const doc = options?.host?.ownerDocument ?? hostDocument
    if (doc === undefined) {
      throw new ExportUnsupported({ message: "html-canvas renderer needs a DOM document" })
    }
    injectCss(doc, options?.css ?? [])
    const host = options?.host ?? doc.body
    const canvas = doc.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    canvas.setAttribute("layoutsubtree", "")
    canvas.setAttribute("content", "drawable")
    canvas.style.cssText = "position:fixed;left:0;top:0;pointer-events:none;"
    const stage = doc.createElement("div")
    stage.setAttribute("drawable", "")
    stage.style.cssText = `position:relative;overflow:hidden;width:${String(size.width)}px;height:${String(size.height)}px;`
    canvas.appendChild(stage)
    host.appendChild(canvas)
    const paintCanvas = canvas as unknown as PaintCanvas
    let disposed = false
    return {
      draw: (node: unknown, sample): Promise<RenderedFrame> => {
        if (disposed) {
          return Promise.reject(
            new RenderFailed({
              message: `renderer "html-canvas" used after dispose at frame ${String(sample.frame)}`,
              frame: sample.frame,
            }),
          )
        }
        mount(stage, node)
        return (async (): Promise<RenderedFrame> => {
          try {
            await doc.fonts.ready
          } catch {
            // Font loading is best-effort; paint still reflects the final fallback text.
          }
          const images = stage.querySelectorAll("img")
          await Promise.all(
            Array.from(images, (img) => img.decode().then(
              () => undefined,
              () => undefined,
            )),
          )
          const { promise, resolve, reject } = Promise.withResolvers<RenderedFrame>()
          const timer = setTimeout(() => {
            paintCanvas.onpaint = null
            reject(
              new RenderFailed({
                message: `renderer "html-canvas" timed out painting frame ${String(sample.frame)}`,
                frame: sample.frame,
              }),
            )
          }, PAINT_TIMEOUT_MS)
          paintCanvas.onpaint = () => {
            clearTimeout(timer)
            paintCanvas.onpaint = null
            try {
              const ctx = paintCanvas.getContext("2d") as unknown as PaintContext | null
              if (ctx === null) throw new Error("2d context is unavailable")
              ctx.reset()
              ctx.drawElementImage(stage, 0, 0)
            } catch (error) {
              const detail = error instanceof Error ? error.message : String(error)
              reject(
                new RenderFailed({
                  message: `renderer "html-canvas" failed at frame ${String(sample.frame)}: ${detail}`,
                  frame: sample.frame,
                }),
              )
              return
            }
            resolve({ kind: "canvas", canvas })
          }
          paintCanvas.requestPaint()
          return promise
        })()
      },
      dispose: () => {
        disposed = true
        canvas.remove()
      },
    }
  },
})
