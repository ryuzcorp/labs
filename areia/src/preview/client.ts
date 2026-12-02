import * as Effect from "effect/Effect";
import { Video } from "areia";
import type { FrameSample, Snapshot } from "areia";
import type { AnyTimeline } from "areia";
import { mount } from "areia/dom";
import { exportToBuffer } from "areia/export";
import type { RenderSurface, VideoCodec } from "areia/export";
import { htmlCanvas, supportsHtmlCanvas } from "areia/renderer/html-canvas";
import timeline from "__areia_view";

const stage = document.getElementById("stage") as HTMLElement;
const viewport = document.getElementById("viewport") as HTMLElement;
const playBtn = document.getElementById("play") as HTMLButtonElement;
const pauseBtn = document.getElementById("pause") as HTMLButtonElement;
const prevBtn = document.getElementById("prev") as HTMLButtonElement;
const nextBtn = document.getElementById("next") as HTMLButtonElement;
const scrub = document.getElementById("scrub") as HTMLInputElement;
const readout = document.getElementById("frame-readout") as HTMLElement;
const markerList = document.getElementById("marker-index") as HTMLOListElement;
const inspector = document.getElementById("inspector") as HTMLElement;
const errors = document.getElementById("errors") as HTMLElement;
const codecSelect = document.getElementById("codec") as HTMLSelectElement;
const exportBtn = document.getElementById("export") as HTMLButtonElement;
const cancelBtn = document.getElementById("export-cancel") as HTMLButtonElement;
const progress = document.getElementById("export-progress") as HTMLProgressElement;
const exportStatus = document.getElementById("export-status") as HTMLElement;
const exportNotice = document.getElementById("export-notice") as HTMLElement;

type ClientSnapshot = Parameters<typeof Video.render>[0];
type ClientEncoded = Parameters<typeof Video.restore>[1];

const meta = {
  width: timeline.resolution.width,
  height: timeline.resolution.height,
  frameRate: timeline.frameRate,
  duration: timeline.duration,
};

/** HTML-in-Canvas stage when the browser paints it; otherwise DOM mount without export. */
const canvasStage = supportsHtmlCanvas();

let snapshot: ClientSnapshot | null = null;
let frame = 0;
let playing = false;
let rafId = 0;
let playOrigin = 0;
let baseFrame = 0;
let revision = -1;
let requestId = 0;

function showError(stage_: string, message: string): void {
  errors.textContent = `${stage_}: ${message}`;
}

function fitStage(): void {
  const rect = viewport.getBoundingClientRect();
  const scale = Math.min(rect.width / meta.width, rect.height / meta.height);
  stage.style.transform = `scale(${Number.isFinite(scale) ? scale : 1})`;
}

function isOutOfRange(value: unknown): value is { readonly _tag: "FrameOutOfRange" } {
  return typeof value === "object" && value !== null && "_tag" in value && value._tag === "FrameOutOfRange";
}

interface MarkerRow {
  readonly frame: number;
  readonly tag: string;
  readonly source: string;
}

function markerIndexOf(value: unknown): readonly MarkerRow[] {
  if (typeof value !== "object" || value === null || !("markers" in value)) return [];
  const markers = value.markers;
  if (!Array.isArray(markers)) return [];
  const rows: MarkerRow[] = [];
  for (const entry of markers) {
    if (typeof entry !== "object" || entry === null) continue;
    if (!("frame" in entry) || typeof entry.frame !== "number") continue;
    if (!("source" in entry) || typeof entry.source !== "string") continue;
    let tag = "?";
    if (
      "marker" in entry &&
      typeof entry.marker === "object" &&
      entry.marker !== null &&
      "_tag" in entry.marker &&
      typeof entry.marker._tag === "string"
    ) {
      tag = entry.marker._tag;
    }
    rows.push({ frame: entry.frame, tag, source: entry.source });
  }
  return rows;
}

function updateMarkerFired(): void {
  for (const item of markerList.querySelectorAll("li")) {
    const button = item.querySelector("button");
    if (button === null) continue;
    const at = Number(button.dataset.frame ?? "NaN");
    item.classList.toggle("fired", Number.isSafeInteger(at) && at <= frame);
  }
}

function renderMarkerIndex(): void {
  markerList.replaceChildren();
  for (const row of markerIndexOf(snapshot)) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `f${row.frame} ${row.tag} (${row.source})`;
    button.dataset.frame = String(row.frame);
    button.addEventListener("click", () => {
      stopPlayback();
      showFrame(row.frame);
    });
    item.append(button);
    markerList.append(item);
  }
  updateMarkerFired();
}

// Live stage surface, opened once per snapshot size. Export uses a separate
// renderer instance so cancelling an export never touches the visible stage.
let liveSurface: RenderSurface | null = null;
let liveSurfaceKey = "";
let drawChain: Promise<void> = Promise.resolve();

async function ensureLiveSurface(): Promise<RenderSurface> {
  const key = `${meta.width}x${meta.height}`;
  if (liveSurface !== null && liveSurfaceKey === key) return liveSurface;
  if (liveSurface !== null) {
    liveSurface.dispose();
    liveSurface = null;
    liveSurfaceKey = "";
  }
  const surface = await htmlCanvas({ host: stage }).open({ width: meta.width, height: meta.height });
  liveSurface = surface;
  liveSurfaceKey = key;
  // The renderer positions its canvas off-screen; the viewer shows it, scaled
  // to fit by the #stage transform in fitStage.
  const canvas = stage.querySelector("canvas");
  if (canvas !== null) {
    canvas.style.position = "relative";
    canvas.style.left = "0";
    canvas.style.top = "0";
    canvas.style.display = "block";
    canvas.style.width = `${meta.width}px`;
    canvas.style.height = `${meta.height}px`;
  }
  return surface;
}

function drawStage(node: unknown, sample: FrameSample): void {
  if (!canvasStage) {
    try {
      mount(stage, node);
    } catch (error: unknown) {
      showError("capture", messageOf(error));
    }
    return;
  }
  const run = async (): Promise<void> => {
    let surface: RenderSurface;
    try {
      surface = await ensureLiveSurface();
    } catch (error: unknown) {
      showError("capture", messageOf(error));
      return;
    }
    try {
      await surface.draw(node, sample);
    } catch (error: unknown) {
      // Keep the last good frame on screen; report the failure.
      showError("capture", messageOf(error));
      return;
    }
    if (errors.textContent !== null && errors.textContent.startsWith("capture:")) {
      errors.textContent = "";
    }
  };
  // Serialize draws so rapid scrubbing cannot paint frames out of order; a
  // rejection never breaks the chain.
  drawChain = drawChain.then(run).then(
    () => undefined,
    () => undefined,
  );
}

function showFrame(index: number): void {
  if (snapshot === null) return;
  const result = Video.render(snapshot, index);
  if (isOutOfRange(result)) return;
  drawStage(result.node, result.sample);
  frame = result.sample.frame;
  readout.textContent = `frame ${result.sample.frame} · ${result.sample.timecode} · ${result.sample.hash.slice(0, 12)}`;
  scrub.value = String(frame);
  updateMarkerFired();
  inspector.textContent = JSON.stringify(
    {
      frame: result.sample.frame,
      time: result.sample.time,
      timecode: result.sample.timecode,
      hash: result.sample.hash,
      markers: result.sample.markers,
      state: result.sample.state,
      keyframes: result.sample.keyframes,
      derived: result.sample.derived,
      generators: result.sample.generators,
      clips: result.clips,
    },
    null,
    2,
  );
}

function stopPlayback(): void {
  playing = false;
  cancelAnimationFrame(rafId);
}

function tick(now: number): void {
  if (!playing || snapshot === null) return;
  const elapsed = (now - playOrigin) / 1000;
  const next = Math.min(meta.duration - 1, baseFrame + Math.floor(elapsed * meta.frameRate));
  showFrame(next);
  if (next >= meta.duration - 1) {
    stopPlayback();
    return;
  }
  rafId = requestAnimationFrame(tick);
}

function startPlayback(): void {
  if (snapshot === null) return;
  stopPlayback();
  playing = true;
  baseFrame = frame;
  playOrigin = performance.now();
  rafId = requestAnimationFrame(tick);
}

playBtn.addEventListener("click", () => startPlayback());
pauseBtn.addEventListener("click", () => stopPlayback());
prevBtn.addEventListener("click", () => {
  stopPlayback();
  showFrame(frame - 1);
});
nextBtn.addEventListener("click", () => {
  stopPlayback();
  showFrame(frame + 1);
});
scrub.addEventListener("input", () => {
  stopPlayback();
  showFrame(Number(scrub.value) | 0);
});
window.addEventListener("keydown", (event) => {
  if (event.key === " ") {
    event.preventDefault();
    if (playing) stopPlayback();
    else startPlayback();
  } else if (event.key === "ArrowLeft") {
    stopPlayback();
    showFrame(frame - 1);
  } else if (event.key === "ArrowRight") {
    stopPlayback();
    showFrame(frame + 1);
  }
});
window.addEventListener("resize", () => fitStage());

function selectedCodec(): VideoCodec {
  const value = codecSelect.value;
  return value === "vp9" || value === "av1" ? value : "avc";
}

function tagOf(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "_tag" in error && typeof error._tag === "string") {
    return error._tag;
  }
  return null;
}

function exportStageOf(error: unknown): string {
  const tag = tagOf(error);
  if (tag === "ExportUnsupported") return "encode";
  if (tag === "RenderFailed") return "capture";
  if (tag === "ExportAborted") return "job";
  return "encode";
}

let exporting = false;
let exportAbort: AbortController | null = null;

function downloadFile(bytes: Uint8Array, mimeType: string): void {
  const ext = mimeType.includes("webm") ? "webm" : "mp4";
  const safe = timeline.name.replace(/[^A-Za-z0-9._-]+/g, "_");
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${safe}.${ext}`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function runExport(): Promise<void> {
  if (exporting || snapshot === null || !canvasStage) return;
  // ClientSnapshot fixes S to unknown; the export loop only needs the AnyTimeline shape.
  const exportSnapshot: Snapshot<AnyTimeline> = snapshot as Snapshot<AnyTimeline>;
  const codec = selectedCodec();
  exporting = true;
  exportAbort = new AbortController();
  exportBtn.disabled = true;
  cancelBtn.disabled = false;
  progress.hidden = false;
  progress.max = meta.duration;
  progress.value = 0;
  exportStatus.textContent = `encoding ${codec}…`;
  try {
    const { bytes, mimeType } = await exportToBuffer({
      snapshot: exportSnapshot,
      renderer: htmlCanvas(),
      settings: { codec },
      signal: exportAbort.signal,
      onFrame: (_sample, index, total) => {
        progress.max = total;
        progress.value = index + 1;
        exportStatus.textContent = `frame ${index + 1} / ${total}`;
      },
    });
    downloadFile(bytes, mimeType);
    exportStatus.textContent = `done · ${meta.duration} frames`;
  } catch (error: unknown) {
    if (tagOf(error) === "ExportAborted") {
      showError("job", "interrupted");
      exportStatus.textContent = "cancelled";
    } else {
      showError(exportStageOf(error), messageOf(error));
      exportStatus.textContent = "failed";
    }
  } finally {
    exporting = false;
    exportAbort = null;
    exportBtn.disabled = !canvasStage;
    cancelBtn.disabled = true;
    progress.hidden = true;
  }
}

exportBtn.addEventListener("click", () => {
  void runExport();
});
cancelBtn.addEventListener("click", () => {
  exportAbort?.abort();
});

function stageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    const tag = error._tag;
    if (tag === "ParamsInvalid") return "params";
    if (tag === "PreparationFailed" || tag === "MarkerOutOfRange" || tag === "TimelineInvalid" || tag === "KeyframesInvalid") {
      return "preparation";
    }
    if (tag === "InputInvalid") return "manifest";
    if (tag === "FrameOutOfRange") return "frame";
  }
  return "job";
}

function messageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return String(error);
}

function asEncoded(value: unknown): ClientEncoded | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("params" in value) || !("prepared" in value)) return null;
  if (typeof value.prepared !== "object" || value.prepared === null) return null;
  return value as ClientEncoded;
}

async function reloadSnapshot(): Promise<void> {
  const my = requestId + 1;
  requestId = my;
  let data: unknown;
  try {
    const res = await fetch("/__areia/snapshot");
    data = (await res.json()) as unknown;
  } catch (error: unknown) {
    if (my !== requestId) return;
    showError("job", error instanceof Error ? error.message : String(error));
    return;
  }
  if (my !== requestId) return;
  if (typeof data !== "object" || data === null || !("revision" in data) || typeof data.revision !== "number") {
    showError("job", "bad snapshot response");
    return;
  }
  if (data.revision < revision) return;
  revision = data.revision;
  if ("error" in data) {
    const failure = data.error;
    if (typeof failure === "object" && failure !== null && "message" in failure) {
      const detail = failure as { readonly stage?: unknown; readonly message?: unknown };
      showError(
        typeof detail.stage === "string" ? detail.stage : "job",
        typeof detail.message === "string" ? detail.message : "snapshot failed",
      );
    } else {
      showError("job", "snapshot failed");
    }
    return;
  }
  const encoded = "encoded" in data ? asEncoded(data.encoded) : null;
  if (encoded === null) {
    showError("job", "bad snapshot response");
    return;
  }
  let restored: ClientSnapshot;
  try {
    restored = Effect.runSync(Video.restore(timeline, encoded)) as ClientSnapshot;
  } catch (error: unknown) {
    showError(stageOf(error), messageOf(error));
    return;
  }
  snapshot = restored;
  errors.textContent = "";
  renderMarkerIndex();
  showFrame(Math.min(frame, meta.duration - 1));
}

const hot = (import.meta as unknown as { hot?: { on: (event: string, cb: () => void) => void } }).hot;
if (hot !== undefined) {
  hot.on("areia:snapshot", () => {
    void reloadSnapshot();
  });
}

if (!canvasStage) {
  exportBtn.disabled = true;
  exportNotice.hidden = false;
}
stage.style.width = `${meta.width}px`;
stage.style.height = `${meta.height}px`;
scrub.min = "0";
scrub.max = String(meta.duration - 1);
fitStage();
void reloadSnapshot();
