import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { ManifestInvalid } from "../src/render/errors.ts";
import { verifyDirectory } from "../src/render/manifest.ts";

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function writeFakeBundle(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, ...rel.split("/"));
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  const listed = Object.keys(files)
    .sort()
    .map((path) => ({ path, sha256: sha256Hex(readFileSync(join(dir, ...path.split("/")))) }));
  const manifest = {
    version: 1,
    composition: { id: "test", width: 64, height: 64, fps: 30, durationInFrames: 2 },
    input: { hello: "world" },
    entries: { html: "bundle/index.html", js: "bundle/headless.mjs" },
    files: listed,
    renderer: {
      areia: "0.1.0",
      playwright: "1.65.1",
      chromium: "159.0.8154.6",
      capture: {
        locale: "en-US",
        timezone: "UTC",
        deviceScaleFactor: 1,
        colorScheme: "light",
        reducedMotion: "reduce",
      },
    },
    encoding: {
      ffmpeg: "ffmpeg version n9.1",
      codec: "libx264",
      pixelFormat: "yuv420p",
      fps: 30,
      width: 64,
      height: 64,
      frames: 2,
    },
  };
  writeFileSync(join(dir, "render.json"), JSON.stringify(manifest));
}

function makeBundle(): string {
  const dir = mkdtempSync(join(tmpdir(), "areia-manifest-"));
  writeFakeBundle(dir, {
    "bundle/index.html": "<!doctype html><html></html>",
    "bundle/headless.mjs": "export default {};",
    "bundle/style.css": "html{margin:0}",
  });
  return dir;
}

describe("manifest verify", () => {
  test("verifies a valid bundle", async () => {
    const dir = makeBundle();
    const verified = await Effect.runPromise(verifyDirectory(dir));
    expect(verified.manifest.composition.id).toBe("test");
    expect(verified.directory).toBe(dir);
    expect(verified.manifest.entries.html).toBe("bundle/index.html");
  });

  test("tampered byte fails ManifestInvalid", async () => {
    const dir = makeBundle();
    writeFileSync(join(dir, "bundle", "headless.mjs"), "export default { tampered: true };");
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("../secret in the file list fails", async () => {
    const dir = makeBundle();
    const raw = JSON.parse(readFileSync(join(dir, "render.json"), "utf8")) as {
      readonly files: readonly { readonly path: string; readonly sha256: string }[];
    };
    const tampered = {
      ...raw,
      files: [...raw.files, { path: "../secret", sha256: "0".repeat(64) }],
    };
    writeFileSync(join(dir, "render.json"), JSON.stringify(tampered));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("entries missing from files fail", async () => {
    const dir = makeBundle();
    const raw = JSON.parse(readFileSync(join(dir, "render.json"), "utf8")) as {
      readonly files: readonly { readonly path: string; readonly sha256: string }[];
    };
    const tampered = {
      ...raw,
      files: raw.files.filter((file) => file.path !== "bundle/headless.mjs"),
    };
    writeFileSync(join(dir, "render.json"), JSON.stringify(tampered));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure._tag).toBe("ManifestInvalid");
  });
});
