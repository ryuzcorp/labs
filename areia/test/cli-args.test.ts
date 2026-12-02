import { describe, expect, test } from "bun:test";
import { formatFailure, parseArgs } from "../src/cli.ts";

describe("parseArgs", () => {
  test("render without --out is an args error", () => {
    const parsed = parseArgs(["render", "a.timeline.tsx", "--params", "p.json"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });

  test("render rejects a non-timeline entry", () => {
    const parsed = parseArgs(["render", "a.view.tsx", "--params", "p.json", "--out", "out/release.mp4"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") {
      expect(parsed.stage).toBe("args");
      expect(parsed.message).toContain(".timeline.");
    }
  });

  test("render rejects a legacy .scene entry", () => {
    const parsed = parseArgs(["render", "a.scene.tsx", "--params", "p.json", "--out", "out/release.mp4"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });

  test("dev rejects a non-timeline entry", () => {
    const parsed = parseArgs(["dev", "intro.view.tsx", "--params", "p.json"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
  });

  test("dev accepts a .timeline.ts entry with the default port", () => {
    expect(parseArgs(["dev", "intro.timeline.ts", "--params", "p.json"])).toEqual({
      _tag: "Dev",
      entry: "intro.timeline.ts",
      params: "p.json",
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

  test("render parses entry, params, out, replayDir", () => {
    const parsed = parseArgs(["render", "a.timeline.tsx", "--params", "p.json", "--out", "out/release.mp4"]);
    expect(parsed).toEqual({
      _tag: "Render",
      entry: "a.timeline.tsx",
      params: "p.json",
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
  test("ParamsInvalid maps to params", () => {
    expect(formatFailure({ _tag: "ParamsInvalid", message: "bad" })).toEqual({ stage: "params", message: "bad" });
  });

  test("PreparationFailed maps to preparation", () => {
    expect(formatFailure({ _tag: "PreparationFailed", message: "bad" })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("MarkerOutOfRange maps to preparation", () => {
    expect(formatFailure({ _tag: "MarkerOutOfRange", message: "bad", frame: 9 })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("TimelineInvalid maps to preparation", () => {
    expect(formatFailure({ _tag: "TimelineInvalid", message: "bad" })).toEqual({
      stage: "preparation",
      message: "bad",
    });
  });

  test("KeyframesInvalid maps to preparation", () => {
    expect(formatFailure({ _tag: "KeyframesInvalid", message: "bad" })).toEqual({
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
