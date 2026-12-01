import * as Effect from "effect/Effect";
import { Composition } from "areia";
import view from "__areia_view";


const stage = document.getElementById("stage") as HTMLElement;
const viewport = document.getElementById("viewport") as HTMLElement;
const playBtn = document.getElementById("play") as HTMLButtonElement;
const pauseBtn = document.getElementById("pause") as HTMLButtonElement;
const prevBtn = document.getElementById("prev") as HTMLButtonElement;
const nextBtn = document.getElementById("next") as HTMLButtonElement;
const scrub = document.getElementById("scrub") as HTMLInputElement;
const readout = document.getElementById("frame-readout") as HTMLElement;
const inspector = document.getElementById("inspector") as HTMLElement;
const errors = document.getElementById("errors") as HTMLElement;

interface PreviewComposition {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly durationInFrames: number;
}

let current: { readonly prepared: unknown; readonly composition: PreviewComposition } | null = null;
let frame = 0;
let playing = false;
let rafId = 0;
let playOrigin = 0;
let baseFrame = 0;
let revision = 0;

function showError(stage_: string, message: string): void {
  errors.textContent = `${stage_}: ${message}`;
}

function fitStage(): void {
  if (current === null) return;
  const rect = viewport.getBoundingClientRect();
  const scale = Math.min(rect.width / current.composition.width, rect.height / current.composition.height);
  stage.style.transform = `scale(${Number.isFinite(scale) ? scale : 1})`;
}

function showFrame(index: number): void {
  if (current === null) return;
  const result = Composition.inspectAt(
    current.prepared as never,
    index,
  ) as { readonly _tag: string; readonly output?: unknown; readonly tracks?: Record<string, unknown> };
  if (result._tag !== "Inspection") return;
  view.mount(stage, result.output);
  frame = index;
  readout.textContent = `frame ${frame}`;
  scrub.value = String(frame);
  const tracks = (result.tracks ?? {}) as Record<
    string,
    { readonly value: number; readonly easing: string; readonly segmentProgress: number }
  >;
  const summary: Record<string, unknown> = {};
  for (const key of Object.keys(tracks)) {
    const track = tracks[key];
    if (track !== undefined) {
      summary[key] = { value: track.value, easing: track.easing, segmentProgress: track.segmentProgress };
    }
  }
  inspector.textContent = JSON.stringify({ tracks: summary, output: result.output }, null, 2);
}

function stopPlayback(): void {
  playing = false;
  cancelAnimationFrame(rafId);
}

function tick(now: number): void {
  if (!playing || current === null) return;
  const elapsed = (now - playOrigin) / 1000;
  const next = Math.min(
    current.composition.durationInFrames - 1,
    baseFrame + Math.floor(elapsed * current.composition.fps),
  );
  showFrame(next);
  if (next >= current.composition.durationInFrames - 1) {
    stopPlayback();
    return;
  }
  rafId = requestAnimationFrame(tick);
}

function startPlayback(): void {
  if (current === null) return;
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
  showFrame(Math.max(0, frame - 1));
});
nextBtn.addEventListener("click", () => {
  stopPlayback();
  if (current !== null) showFrame(Math.min(current.composition.durationInFrames - 1, frame + 1));
});
scrub.addEventListener("input", () => {
  stopPlayback();
  showFrame(Math.max(0, Number(scrub.value) | 0));
});
window.addEventListener("resize", () => fitStage());

async function prepareFromProps(raw: unknown): Promise<void> {
  revision += 1;
  const myRevision = revision;
  try {
    const prepared = await Effect.runPromise(Composition.prepare(view.composition as never, raw as never));
    if (myRevision !== revision) return;
    const composition = (prepared as { readonly composition: PreviewComposition }).composition;
    current = { prepared, composition };
    stage.style.width = `${composition.width}px`;
    stage.style.height = `${composition.height}px`;
    scrub.min = "0";
    scrub.max = String(composition.durationInFrames - 1);
    errors.textContent = "";
    stopPlayback();
    fitStage();
    showFrame(0);
  } catch (error) {
    if (myRevision !== revision) return;
    const failure = error as { readonly _tag?: string; readonly message?: string };
    const tag = failure._tag ?? "PreparationFailed";
    showError(tag === "PropsInvalid" ? "props" : "preparation", failure.message ?? String(error));
  }
}

async function reloadProps(): Promise<void> {
  const res = await fetch("/__areia/props");
  const raw: unknown = await res.json();
  await prepareFromProps(raw);
}

const hot = (import.meta as unknown as { hot?: { on: (event: string, cb: () => void) => void } }).hot;
if (hot !== undefined) {
  hot.on("areia:props", () => {
    void reloadProps();
  });
}

void reloadProps();
