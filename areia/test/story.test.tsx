/** @jsxImportSource areia/dom */
import { describe, expect, test } from "bun:test";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Cue, Track } from "../src/index.ts";
import { Scene } from "../src/dom/index.ts";
import { Locator, VideoAssertionError, VideoStory } from "../src/testing/index.ts";

const StoryCue = Cue.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
});

const ReleaseLike = Scene.define({
  name: "ReleaseLike",
  size: { width: 1920, height: 1080 },
  fps: 30,
  duration: 120,
  props: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  model: Schema.Struct({ label: Schema.Boolean, pulse: Schema.Number }),
  cue: StoryCue,
  tracks: { entrance: Track.keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "outCubic" }]) },
}).make({
  init: () => ({ label: false, pulse: 0 }),
  script: () => [Cue.at(24, StoryCue.LabelShown())],
  rules: [Cue.after(StoryCue.LabelShown, 12, () => StoryCue.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ tracks }) => ({ opacity: tracks.entrance, offsetY: (1 - tracks.entrance) * 32 }),
  view: ({ props, model }) => (
    <section>
      <h1>{props.product}</h1>
      <p>{props.headline}</p>
      {model.label ? <p>Areia</p> : null}
    </section>
  ),
});

const props = { product: "Meridian", headline: "Watch this space" };

describe("VideoStory", () => {
  test("reads derived state, cues, model and view text across frames", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, props));
    expect(story.frame).toBe(0);

    story.seek(9).expectDerived({ opacity: 0.875, offsetY: 4 });

    const dark = story.seek(23);
    dark.expectCues([]);
    dark.expectModel({ label: false });
    dark.expect(Locator.text("Areia")).not.toExist();

    const shown = story.seek(24);
    shown.expectCues(["LabelShown"]);
    shown.expectModel({ label: true, pulse: 0 });
    shown.expect(Locator.text("Areia")).toExist();

    const pulsed = story.seek(36);
    pulsed.expectModel({ pulse: 1 });
    pulsed.expectCues(["Pulsed"]);
    pulsed.expect(Locator.tag("h1")).toHaveText("Meridian");
  });

  test("seek outside the duration throws VideoAssertionError naming the frame", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, props));
    try {
      story.seek(120);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(VideoAssertionError);
      expect((error as VideoAssertionError).message).toContain("120");
    }
  });

  test("a failing expectation throws VideoAssertionError naming the frame", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, props));
    try {
      story.seek(36).expectModel({ pulse: 999 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(VideoAssertionError);
      expect((error as VideoAssertionError).message).toContain("36");
    }
  });

  test("check passes for a deterministic scene", async () => {
    await Effect.runPromise(VideoStory.check(ReleaseLike, props));
  });

  test("check fails for a nondeterministic scene", async () => {
    let ticks = 0;
    const FlakyCue = Cue.TaggedEnum({ Tick: {} });
    const Flaky = Scene.define({
      name: "Flaky",
      size: { width: 640, height: 360 },
      fps: 30,
      duration: 30,
      props: Schema.Struct({ title: Schema.String }),
      model: Schema.Struct({ on: Schema.Boolean }),
      cue: FlakyCue,
      tracks: {},
    }).make({
      init: () => ({ on: false }),
      derive: () => ({ tick: ticks++ }),
      view: () => <section>shifty</section>,
    });
    try {
      await Effect.runPromise(VideoStory.check(Flaky, { title: "x" }));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(VideoAssertionError);
    }
  });
});
