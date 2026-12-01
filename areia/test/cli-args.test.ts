import { describe, expect, test } from "bun:test";
import { formatFailure, parseArgs } from "../src/cli.ts";

describe("parseArgs", () => {
  test("render without --out is an args error", () => {
    const parsed = parseArgs(["render", "a.view.tsx", "--props", "p.json"]);
    expect(parsed._tag).toBe("ArgsError");
    if (parsed._tag === "ArgsError") expect(parsed.stage).toBe("args");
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
    const parsed = parseArgs(["render", "a.view.tsx", "--props", "p.json", "--out", "out/release.mp4"]);
    expect(parsed).toEqual({
      _tag: "Render",
      entry: "a.view.tsx",
      props: "p.json",
      out: "out/release.mp4",
      replayDir: "out/release.areia",
    });
  });
});

describe("formatFailure", () => {
  test("PropsInvalid maps to props", () => {
    expect(formatFailure({ _tag: "PropsInvalid", message: "bad" })).toEqual({ stage: "props", message: "bad" });
  });

  test("FrameOutOfRange maps to frame", () => {
    expect(formatFailure({ _tag: "FrameOutOfRange", message: "nope" })).toEqual({ stage: "frame", message: "nope" });
  });
});
