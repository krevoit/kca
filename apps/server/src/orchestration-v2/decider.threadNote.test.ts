import { assert, describe, it } from "@effect/vitest";
import {
  CommandId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as CommandReceiptStore from "./CommandReceiptStore.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";

// KCA fork sticky-note behavior, ported from the deleted V1
const projectId = ProjectId.make("project:thread-note");
const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.1-codex",
} as const;

const adapter = {
  instanceId: modelSelection.instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("provider execution is disabled in thread note tests"),
} as ProviderAdapter.ProviderAdapter["Service"];

function makeHarness() {
  const layerDatabase = SqlitePersistence.layerMemory;
  const layerRegistry = ProviderAdapterRegistry.layerFromAdapters([adapter]);
  const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
    { name: "thread-note" },
    layerRegistry,
    { databaseLayer: layerDatabase, runEffectWorker: false },
  );
  const layerThreadManagement = ThreadManagement.layer.pipe(Layer.provide(layerOrchestrator));
  return {
    layer: Layer.mergeAll(
      layerThreadManagement,
      layerDatabase,
      ProjectionStore.layer.pipe(Layer.provide(layerDatabase)),
    ).pipe(
      Layer.provideMerge(ServerSettings.layerTest()),
      Layer.provideMerge(CommandReceiptStore.layer.pipe(Layer.provide(layerDatabase))),
      Layer.provideMerge(NodeCrypto.layerDigest),
    ),
  };
}

function createThread(input: { readonly command: string; readonly thread: string }) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const threadId = ThreadId.make(input.thread);
    yield* threads.dispatch({
      type: "thread.create",
      commandId: CommandId.make(input.command),
      threadId,
      projectId,
      title: "Seed title",
      modelSelection,
      runtimeMode: "full-access",
      interactionMode: "default",
      branch: null,
      worktreePath: null,
      createdBy: "user",
      creationSource: "web",
    });
    return threadId;
  });
}

function readNote(threadId: ThreadId) {
  return Effect.gen(function* () {
    const threads = yield* ThreadManagement.ThreadManagementService;
    const projection = yield* threads.getThreadProjection(threadId);
    return projection.thread.note;
  });
}

describe("thread sticky notes", () => {
  it.effect("carries a note through to the projection", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const threadId = yield* createThread({
        command: "command:note:carry:create",
        thread: "thread:note:carry",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:carry:1"),
        threadId,
        note: "ship it",
      });
      assert.equal(yield* readNote(threadId), "ship it");
      const store = yield* ProjectionStore.ProjectionStoreV2;
      assert.equal((yield* store.getThreadShell(threadId))?.note, "ship it");
    }).pipe(Effect.provide(makeHarness().layer)),
  );

  it.effect("normalises blank notes to null", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const threadId = yield* createThread({
        command: "command:note:blank:create",
        thread: "thread:note:blank",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:blank:1"),
        threadId,
        note: "   ",
      });
      assert.isNull(yield* readNote(threadId));
    }).pipe(Effect.provide(makeHarness().layer)),
  );

  it.effect("clears the note on explicit null", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const threadId = yield* createThread({
        command: "command:note:clear:create",
        thread: "thread:note:clear",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:clear:1"),
        threadId,
        note: "ship it",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:clear:2"),
        threadId,
        note: null,
      });
      assert.isNull(yield* readNote(threadId));
    }).pipe(Effect.provide(makeHarness().layer)),
  );

  it.effect("leaves the note untouched when absent", () =>
    Effect.gen(function* () {
      const threads = yield* ThreadManagement.ThreadManagementService;
      const threadId = yield* createThread({
        command: "command:note:keep:create",
        thread: "thread:note:keep",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:keep:1"),
        threadId,
        note: "ship it",
      });
      yield* threads.dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make("command:note:keep:2"),
        threadId,
        title: "Renamed",
      });
      assert.equal(yield* readNote(threadId), "ship it");
    }).pipe(Effect.provide(makeHarness().layer)),
  );
});
