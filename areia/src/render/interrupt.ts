import type { ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";

/**
 * Last-resort cleanup for abrupt exits. The render executor runs inside the
 * in-memory job runner's fibers, so a CLI interrupt can `process.exit`
 * before those fibers' finalizers run. Everything tracked here is removed
 * synchronously on process exit; normal completion untracks first.
 */
const frameDirs = new Set<string>();
const encodes = new Set<{ readonly child: ChildProcess; readonly partial: string }>();
let hooked = false;

function hookOnce(): void {
  if (hooked) return;
  hooked = true;
  process.on("exit", () => {
    for (const { child, partial } of encodes) {
      try {
        child.kill("SIGKILL");
      } catch {
        // already exited
      }
      try {
        rmSync(partial, { force: true });
      } catch {
        // ignore cleanup failures
      }
    }
    for (const dir of frameDirs) {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failures
      }
    }
  });
}

/** Track a temp frames dir until `untrack` runs. Returns the untrack function. */
export function trackFrameDir(dir: string): () => void {
  hookOnce();
  frameDirs.add(dir);
  return () => {
    frameDirs.delete(dir);
  };
}

/** Track an in-flight ffmpeg child and its partial output. Returns untrack. */
export function trackEncode(child: ChildProcess, partial: string): () => void {
  hookOnce();
  const entry = { child, partial };
  encodes.add(entry);
  return () => {
    encodes.delete(entry);
  };
}
