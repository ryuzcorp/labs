import { describe, expect, test } from "bun:test";
import { formatFailure, parseArgs } from "../src/cli.ts";

describe("parseArgs", () => {
  test("render without --out is an args error", () => {
    const parsed = parseArgs(["render", "a.scene.tsx", "--props", "p.json"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });

  test("render rejects a non-scene entry", () => {
    const parsed = parseArgs(["render", "a.view.tsx", "--props", "p.json", "--out", "out/release.mp4"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") {
      expect(parsed.stage).toBe("args");
      expect(parsed.message).toContain(".scene.");
    }
  });

  test("dev rejects a non-scene entry", () => {
    const parsed = parseArgs(["dev", "intro.view.tsx", "--props", "p.json"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });

  test("dev accepts a .scene.ts entry with the default port", () => {
    expect(parseArgs(["dev", "intro.scene.ts", "--props", "p.json"])).toEqual({
      _tag: "Dev",
      entry: "intro.scene.ts",
      props: "p.json",
      port: 4173,
    });
  });

  test("inspect without --frame is an error", () => {
    const parsed = parseArgs(["inspect", "out/release.areia/render.json"]);
    expect(parsed._tag).toBe("ArgsError");
  });

  test("replay with neither --frame nor --out is an error", () => {
    const parsed = parseArgs(["replay", "out/release.areia/render.json"]);
    expect(parsed._tag).toBe("ArgsError");
  });

  test("render parses entry, props, out, replayDir", () => {
    const parsed = parseArgs(["render", "a.scene.tsx", "--props", "p.json", "--out", "out/release.mp4"]);
    expect(parsed).toEqual({
      _tag: "Render",
      entry: "a.scene.tsx",
      props: "p.json",
      out: "out/release.mp4",
      replayDir: "out/release.areia",
    });
  });

  test("status parses", () => {
    expect(parseArgs(["status"])).toEqual({ _tag: "Status" });
  });

  test("unknown command is an args error", () => {
    const parsed = parseArgs(["bogus"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });
});

describe("formatFailure", () => {
  test("PropsInvalid maps to props", () => {
    expect(formatFailure({ _tag: "PropsInvalid", message: "bad" })).toEqual({ stage: "props", message: "bad" });
  });

  test("PreparationFailed maps to preparation", () => {
    expect(formatFailure({ _tag: "PreparationFailed", message: "bad" })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("CueOutOfRange maps to preparation", () => {
    expect(formatFailure({ _tag: "CueOutOfRange", message: "bad", frame: 9 })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("SceneInvalid maps to preparation", () => {
    expect(formatFailure({ _tag: "SceneInvalid", message: "bad" })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("ManifestInvalid maps to manifest", () => {
    expect(formatFailure({ _tag: "ManifestInvalid", message: "bad" })).toEqual({
      stage: "manifest",
      message: "bad",
    });
  });

  test("FrameOutOfRange maps to frame", () => {
    expect(formatFailure({ _tag: "FrameOutOfRange", message: "nope" })).toEqual({ stage: "frame", message: "nope" });
  });

  test("ArgsError keeps its stage", () => {
    expect(formatFailure({ _tag: "ArgsError", stage: "args", message: "bad entry" })).toEqual({
      stage: "args",
      message: "bad entry",
    });
  });
});
