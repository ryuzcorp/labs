import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { ManifestInvalid } from "../src/render/errors.ts";
import { verifyDirectory } from "../src/render/manifest.ts";
import type { RenderManifestV4 } from "../src/render/manifest.ts";

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const CHECKSUMS = ["ab".repeat(8), "cd".repeat(8)];

function writeFakeBundle(dir: string, files: Record<string, string>, checksums: readonly string[] = CHECKSUMS): void {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, ...rel.split("/"));
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  const listed = Object.keys(files)
    .sort()
    .map((path) => ({ path, sha256: sha256Hex(readFileSync(join(dir, ...path.split("/")))) }));
  const manifest: RenderManifestV4 = {
    version: 4,
    timeline: { name: "test", width: 64, height: 64, frameRate: 30, duration: 2 },
    input: { params: { hello: "world" }, prepared: {} },
    checksums: [...checksums],
    entries: { html: "bundle/index.html", js: "bundle/headless.mjs" },
    files: listed,
    renderer: {
      areia: "0.1.0",
      playwright: "1.65.1",
      chromium: "159.0.8154.6",
      id: "html-canvas",
      capture: {
        locale: "en-US",
        timezone: "UTC",
        deviceScaleFactor: 1,
      },
    },
    encoding: {
      encoder: "webcodecs",
      codec: "avc",
      bitrate: 8_000_000,
      container: "mp4",
      frameRate: 30,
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

function rewriteManifest(dir: string, edit: (raw: Record<string, unknown>) => Record<string, unknown>): void {
  const raw = JSON.parse(readFileSync(join(dir, "render.json"), "utf8")) as Record<string, unknown>;
  writeFileSync(join(dir, "render.json"), JSON.stringify(edit(raw)));
}

describe("manifest verify", () => {
  test("verifies a valid bundle", async () => {
    const dir = makeBundle();
    const verified = await Effect.runPromise(verifyDirectory(dir));
    expect(verified.manifest.version).toBe(4);
    expect(verified.manifest.timeline.name).toBe("test");
    expect(verified.manifest.timeline.frameRate).toBe(30);
    expect(verified.manifest.renderer.id).toBe("html-canvas");
    expect(verified.manifest.renderer.capture).toEqual({
      locale: "en-US",
      timezone: "UTC",
      deviceScaleFactor: 1,
    });
    expect(verified.manifest.encoding).toEqual({
      encoder: "webcodecs",
      codec: "avc",
      bitrate: 8_000_000,
      container: "mp4",
      frameRate: 30,
      width: 64,
      height: 64,
      frames: 2,
    });
    expect(verified.manifest.checksums).toHaveLength(2);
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
    rewriteManifest(dir, (raw) => ({
      ...raw,
      files: [...(raw["files"] as readonly unknown[]), { path: "../secret", sha256: "0".repeat(64) }],
    }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("entries missing from files fail", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({
      ...raw,
      files: (raw["files"] as readonly { readonly path: string }[]).filter(
        (file) => file.path !== "bundle/headless.mjs",
      ),
    }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("non-hex checksum fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({ ...raw, checksums: ["not-a-hex-string!!", "cd".repeat(8)] }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("checksums length mismatch fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({ ...raw, checksums: ["ab".repeat(8)] }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("wrong version fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({ ...raw, version: 3 }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("unexpected renderer id fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({
      ...raw,
      renderer: { ...(raw["renderer"] as Record<string, unknown>), id: "canvaskit" },
    }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("unknown encoding codec fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({
      ...raw,
      encoding: { ...(raw["encoding"] as Record<string, unknown>), codec: "hevc" },
    }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("ffmpeg-style encoding block fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => ({
      ...raw,
      encoding: {
        ffmpeg: "ffmpeg version n9.1",
        codec: "libx264",
        pixelFormat: "yuv420p",
        frameRate: 30,
        width: 64,
        height: 64,
        frames: 2,
      },
    }));
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });

  test("v2 timeline block name fails ManifestInvalid", async () => {
    const dir = makeBundle();
    rewriteManifest(dir, (raw) => {
      const { timeline, ...rest } = raw;
      const v2 = timeline as Record<string, unknown>;
      return { ...rest, scene: { ...v2, fps: v2["frameRate"] } };
    });
    const failure = await Effect.runPromise(Effect.flip(verifyDirectory(dir)));
    expect(failure).toBeInstanceOf(ManifestInvalid);
    expect(failure._tag).toBe("ManifestInvalid");
  });
});
