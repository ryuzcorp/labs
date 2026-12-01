import { expect, test } from "bun:test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Story } from "@alchemy.run/domain/Story";
import {
  Areia,
  CompleteRender,
  DispatchRender,
  InMemory,
  QueueRender,
  RenderCompleted,
  RenderExecutor,
  RenderJob,
  RenderJobFailed,
  RenderJobs,
  RenderQueued,
  RenderStarted,
  StaleAttempt,
  StartRender,
} from "../src/alchemy/index.ts";
import type { ArtifactRef, RenderRequest } from "../src/alchemy/index.ts";

const SilentDispatch = DispatchRender.toLayer(Effect.succeed(() => Effect.void));

test("stale attempt is rejected, matching attempt completes", () =>
  Effect.runPromise(
    Story.make(Areia, { layer: SilentDispatch })(
      Story.when(
        RenderJob.ref("story-1"),
        new QueueRender({ manifestId: "m1", target: { _tag: "Mp4" } }),
      ),
      Story.then(
        RenderJob.ref("story-1"),
        new RenderQueued({ manifestId: "m1", target: { _tag: "Mp4" } }),
      ),
      Story.when(RenderJob.ref("story-1"), new StartRender({ attemptId: "a1" })),
      Story.then(RenderJob.ref("story-1"), new RenderStarted({ attemptId: "a1" })),
      Story.when(
        RenderJob.ref("story-1"),
        new CompleteRender({ attemptId: "a2", artifact: "/tmp/x.mp4" }),
      ),
      Story.rejected(new StaleAttempt()),
      Story.when(
        RenderJob.ref("story-1"),
        new CompleteRender({ attemptId: "a1", artifact: "/tmp/x.mp4" }),
      ),
      Story.then(RenderJob.ref("story-1"), new RenderCompleted({ artifact: "/tmp/x.mp4" })),
    ),
  ));

test("duplicate submit executes once and returns the artifact", async () => {
  let calls = 0;
  const executorLayer = Layer.succeed(RenderExecutor, {
    execute: (request: RenderRequest): Effect.Effect<ArtifactRef, RenderJobFailed> => {
      calls++;
      expect(request.manifestId).toBe("m1");
      return Effect.succeed({ path: "/tmp/a.mp4" });
    },
  });
  const live = Layer.provide(InMemory, executorLayer);
  const artifact = await Effect.runPromise(
    Effect.gen(function* () {
      const svc = yield* RenderJobs;
      const first = yield* svc.submit({ manifestId: "m1", target: { _tag: "Mp4" } });
      const second = yield* svc.submit({ manifestId: "m1", target: { _tag: "Mp4" } });
      expect(second.id).toBe(first.id);
      return yield* svc.awaitResult(first.id);
    }).pipe(Effect.provide(live)),
  );
  expect(artifact).toEqual({ path: "/tmp/a.mp4" });
  expect(calls).toBe(1);
});

test("executor failure records a failed render and does not run twice", async () => {
  let calls = 0;
  const executorLayer = Layer.succeed(RenderExecutor, {
    execute: (_request: RenderRequest): Effect.Effect<ArtifactRef, RenderJobFailed> =>
      Effect.andThen(
        Effect.sync(() => {
          calls++;
        }),
        Effect.fail(new RenderJobFailed({ stage: "capture", summary: "boom" })),
      ),
  });
  const live = Layer.provide(InMemory, executorLayer);
  const observed = await Effect.runPromise(
    Effect.gen(function* () {
      const svc = yield* RenderJobs;
      const { id } = yield* svc.submit({ manifestId: "m9", target: { _tag: "Png", frame: 3 } });
      const failure = yield* Effect.flip(svc.awaitResult(id));
      expect(failure.stage).toBe("capture");
      expect(failure.summary).toBe("boom");
      yield* svc.submit({ manifestId: "m9", target: { _tag: "Png", frame: 3 } });
      yield* Effect.sleep("500 millis");
      return calls;
    }).pipe(Effect.provide(live)),
  );
  expect(observed).toBe(1);
});
