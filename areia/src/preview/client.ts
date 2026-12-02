import * as Effect from "effect/Effect";
import { Video } from "areia";
import { mount } from "areia/dom";
import scene from "__areia_view";

const stage = document.getElementById("stage") as HTMLElement;
const viewport = document.getElementById("viewport") as HTMLElement;
const playBtn = document.getElementById("play") as HTMLButtonElement;
const pauseBtn = document.getElementById("pause") as HTMLButtonElement;
const prevBtn = document.getElementById("prev") as HTMLButtonElement;
const nextBtn = document.getElementById("next") as HTMLButtonElement;
const scrub = document.getElementById("scrub") as HTMLInputElement;
const readout = document.getElementById("frame-readout") as HTMLElement;
const cueList = document.getElementById("cue-timeline") as HTMLOListElement;
const inspector = document.getElementById("inspector") as HTMLElement;
const errors = document.getElementById("errors") as HTMLElement;

type ClientSnapshot = Parameters<typeof Video.render>[0];
type ClientEncoded = Parameters<typeof Video.restore>[1];

const def = scene["~areia"];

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
  const scale = Math.min(rect.width / def.width, rect.height / def.height);
  stage.style.transform = `scale(${Number.isFinite(scale) ? scale : 1})`;
}

function isOutOfRange(value: unknown): value is { readonly _tag: "FrameOutOfRange" } {
  return typeof value === "object" && value !== null && "_tag" in value && value._tag === "FrameOutOfRange";
}

interface CueRow {
  readonly frame: number;
  readonly tag: string;
  readonly source: string;
}

function timelineOf(value: unknown): readonly CueRow[] {
  if (typeof value !== "object" || value === null || !("timeline" in value)) return [];
  const timeline = value.timeline;
  if (!Array.isArray(timeline)) return [];
  const rows: CueRow[] = [];
  for (const entry of timeline) {
    if (typeof entry !== "object" || entry === null) continue;
    if (!("frame" in entry) || typeof entry.frame !== "number") continue;
    if (!("source" in entry) || typeof entry.source !== "string") continue;
    let tag = "?";
    if (
      "cue" in entry &&
      typeof entry.cue === "object" &&
      entry.cue !== null &&
      "_tag" in entry.cue &&
      typeof entry.cue._tag === "string"
    ) {
      tag = entry.cue._tag;
    }
    rows.push({ frame: entry.frame, tag, source: entry.source });
  }
  return rows;
}

function updateCueFired(): void {
  for (const item of cueList.querySelectorAll("li")) {
    const button = item.querySelector("button");
    if (button === null) continue;
    const at = Number(button.dataset.frame ?? "NaN");
    item.classList.toggle("fired", Number.isSafeInteger(at) && at <= frame);
  }
}

function renderCueTimeline(): void {
  cueList.replaceChildren();
  for (const row of timelineOf(snapshot)) {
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
    cueList.append(item);
  }
  updateCueFired();
}

function showFrame(index: number): void {
  if (snapshot === null) return;
  const result = Video.render(snapshot, index);
  if (isOutOfRange(result)) return;
  mount(stage, result.node);
  frame = result.state.frame;
  readout.textContent = `frame ${result.state.frame} · t=${result.state.time.toFixed(2)}s · ${result.state.hash.slice(0, 12)}`;
  scrub.value = String(frame);
  updateCueFired();
  inspector.textContent = JSON.stringify(
    {
      frame: result.state.frame,
      time: result.state.time,
      hash: result.state.hash,
      cues: result.state.cues,
      model: result.state.model,
      tracks: result.state.tracks,
      derived: result.state.derived,
      simulations: result.state.simulations,
      children: result.children,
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
  const next = Math.min(def.duration - 1, baseFrame + Math.floor(elapsed * def.fps));
  showFrame(next);
  if (next >= def.duration - 1) {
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

function stageOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "_tag" in error) {
    const tag = error._tag;
    if (tag === "PropsInvalid") return "props";
    if (tag === "PreparationFailed" || tag === "CueOutOfRange" || tag === "SceneInvalid") return "preparation";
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
  if (!("props" in value) || !("prepared" in value)) return null;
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
    restored = Effect.runSync(Video.restore(scene, encoded)) as ClientSnapshot;
  } catch (error: unknown) {
    showError(stageOf(error), messageOf(error));
    return;
  }
  snapshot = restored;
  errors.textContent = "";
  renderCueTimeline();
  showFrame(Math.min(frame, def.duration - 1));
}

const hot = (import.meta as unknown as { hot?: { on: (event: string, cb: () => void) => void } }).hot;
if (hot !== undefined) {
  hot.on("areia:snapshot", () => {
    void reloadSnapshot();
  });
}

stage.style.width = `${def.width}px`;
stage.style.height = `${def.height}px`;
scrub.min = "0";
scrub.max = String(def.duration - 1);
fitStage();
void reloadSnapshot();
