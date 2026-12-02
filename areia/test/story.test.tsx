/** @jsxImportSource areia/dom */
import { describe, expect, test } from "bun:test";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Marker } from "../src/index.ts";
import { Timeline } from "../src/dom/index.ts";
import { Locator, VideoAssertionError, VideoStory } from "../src/testing/index.ts";

const StoryMarker = Marker.TaggedEnum({
  LabelShown: {},
  Pulsed: { strength: Schema.Number },
});

const ReleaseLike = Timeline.define({
  name: "ReleaseLike",
  resolution: { width: 1920, height: 1080 },
  frameRate: 30,
  duration: 120,
  params: Schema.Struct({ product: Schema.String, headline: Schema.String }),
  state: Schema.Struct({ label: Schema.Boolean, pulse: Schema.Number }),
  markers: StoryMarker,
  keyframes: { entrance: [{ frame: 0, value: 0 }, { frame: 18, value: 1, ease: "easeOut" }] },
}).make({
  init: () => ({ label: false, pulse: 0 }),
  markers: () => [Marker.at(24, StoryMarker.LabelShown())],
  rules: [Marker.after(StoryMarker.LabelShown, 12, () => StoryMarker.Pulsed({ strength: 1 }))],
  evolve: {
    LabelShown: ($) => $.evolve({ label: true }),
    Pulsed: ($, { strength }) => $.evolve({ pulse: strength }),
  },
  derive: ({ keyframes }) => ({ opacity: keyframes.entrance, offsetY: (1 - keyframes.entrance) * 32 }),
  view: ({ params, state }) => (
    <section>
      <h1>{params.product}</h1>
      <p>{params.headline}</p>
      {state.label ? <p>Areia</p> : null}
    </section>
  ),
});

const params = { product: "Meridian", headline: "Watch this space" };

describe("VideoStory", () => {
  test("reads derived state, markers, timeline state and view text across frames", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, params));
    expect(story.frame).toBe(0);

    story.seek(9).expectDerived({ opacity: 0.875, offsetY: 4 });
    story.seek(9).expectKeyframes({ entrance: 0.875 });

    const dark = story.seek(23);
    dark.expectMarkers([]);
    dark.expectState({ label: false });
    dark.expect(Locator.text("Areia")).not.toExist();

    const shown = story.seek(24);
    shown.expectMarkers(["LabelShown"]);
    shown.expectState({ label: true, pulse: 0 });
    shown.expect(Locator.text("Areia")).toExist();

    const pulsed = story.seek(36);
    pulsed.expectState({ pulse: 1 });
    pulsed.expectMarkers(["Pulsed"]);
    pulsed.expect(Locator.tag("h1")).toHaveText("Meridian");
  });

  test("seek outside the duration throws VideoAssertionError naming the frame", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, params));
    try {
      story.seek(120);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(VideoAssertionError);
      expect((error as VideoAssertionError).message).toContain("120");
    }
  });

  test("a failing expectation throws VideoAssertionError naming the frame", async () => {
    const story = await Effect.runPromise(VideoStory.make(ReleaseLike, params));
    try {
      story.seek(36).expectState({ pulse: 999 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(VideoAssertionError);
      expect((error as VideoAssertionError).message).toContain("36");
    }
  });

  test("check passes for a deterministic timeline", async () => {
    await Effect.runPromise(VideoStory.check(ReleaseLike, params));
  });

  test("check fails for a nondeterministic timeline", async () => {
    let ticks = 0;
    const FlakyMarker = Marker.TaggedEnum({ Tick: {} });
    const Flaky = Timeline.define({
      name: "Flaky",
      resolution: { width: 640, height: 360 },
      frameRate: 30,
      duration: 30,
      params: Schema.Struct({ title: Schema.String }),
      state: Schema.Struct({ on: Schema.Boolean }),
      markers: FlakyMarker,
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
