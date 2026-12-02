import { rmSync } from "node:fs";

/**
 * Last-resort cleanup for abrupt exits. The browser host writes MP4 bytes to
 * `<out>.partial` and renames on success, so a CLI interrupt can `process.exit`
 * before the host's finalizers run. Every tracked partial is removed
 * synchronously on process exit; normal completion untracks first.
 */
const partials = new Set<string>();
let hooked = false;

function hookOnce(): void {
  if (hooked) return;
  hooked = true;
  process.on("exit", () => {
    for (const partial of partials) {
      try {
        rmSync(partial, { force: true });
      } catch {
        // ignore cleanup failures
      }
    }
  });
}

/** Track an in-flight `<out>.partial` file until `untrack` runs. Returns the untrack function. */
export function trackPartial(partial: string): () => void {
  hookOnce();
  partials.add(partial);
  return () => {
    partials.delete(partial);
  };
}
