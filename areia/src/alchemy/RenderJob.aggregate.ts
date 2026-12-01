import * as Domain from "@alchemy.run/domain";
import * as Schema from "effect/Schema";
import { RenderId, RenderTarget } from "./id.ts";
import { NotNew, QueueRender, RenderQueued } from "./QueueRender.command.ts";
import { NotQueued, RenderStarted, StartRender } from "./StartRender.command.ts";
import {
  CompleteRender,
  NotRunning,
  RenderCompleted,
  StaleAttempt,
} from "./CompleteRender.command.ts";
import { FailRender, RenderFailed } from "./FailRender.command.ts";

const NewState = Schema.Struct({ _tag: Schema.Literal("New") });
const QueuedState = Schema.Struct({
  _tag: Schema.Literal("Queued"),
  manifestId: Schema.String,
  target: RenderTarget,
});
const RunningState = Schema.Struct({
  _tag: Schema.Literal("Running"),
  manifestId: Schema.String,
  target: RenderTarget,
  attemptId: Schema.String,
});
const CompletedState = Schema.Struct({
  _tag: Schema.Literal("Completed"),
  manifestId: Schema.String,
  target: RenderTarget,
  attemptId: Schema.String,
  artifact: Schema.String,
});
const FailedState = Schema.Struct({
  _tag: Schema.Literal("Failed"),
  manifestId: Schema.String,
  target: RenderTarget,
  attemptId: Schema.String,
  stage: Schema.String,
  summary: Schema.String,
});

export const RenderJobState = Schema.Union([
  NewState,
  QueuedState,
  RunningState,
  CompletedState,
  FailedState,
]);
export class RenderJob extends Domain.Aggregate("RenderJob", {
  id: RenderId,
  state: RenderJobState,
  initial: { _tag: "New" },
  commands: [QueueRender, StartRender, CompleteRender, FailRender],
  decide: {
    QueueRender: (state, cmd) =>
      state._tag === "New"
        ? [new RenderQueued({ manifestId: cmd.manifestId, target: cmd.target })]
        : new NotNew(),
    StartRender: (state, cmd) =>
      state._tag === "Queued"
        ? [new RenderStarted({ attemptId: cmd.attemptId })]
        : new NotQueued(),
    CompleteRender: (state, cmd) => {
      if (state._tag !== "Running") return new NotRunning();
      if (state.attemptId !== cmd.attemptId) return new StaleAttempt();
      return [new RenderCompleted({ artifact: cmd.artifact })];
    },
    FailRender: (state, cmd) => {
      if (state._tag !== "Running") return new NotRunning();
      if (state.attemptId !== cmd.attemptId) return new StaleAttempt();
      return [new RenderFailed({ stage: cmd.stage, summary: cmd.summary })];
    },
  },
  evolve: {
    RenderQueued: (_state, event) => ({
      _tag: "Queued" as const,
      manifestId: event.manifestId,
      target: event.target,
    }),
    RenderStarted: (state, event) =>
      state._tag === "Queued"
        ? {
          _tag: "Running" as const,
          manifestId: state.manifestId,
          target: state.target,
          attemptId: event.attemptId,
        }
        : state,
    RenderCompleted: (state, event) =>
      state._tag === "Running"
        ? {
          _tag: "Completed" as const,
          manifestId: state.manifestId,
          target: state.target,
          attemptId: state.attemptId,
          artifact: event.artifact,
        }
        : state,
    RenderFailed: (state, event) =>
      state._tag === "Running"
        ? {
          _tag: "Failed" as const,
          manifestId: state.manifestId,
          target: state.target,
          attemptId: state.attemptId,
          stage: event.stage,
          summary: event.summary,
        }
        : state,
  },
}) {}
