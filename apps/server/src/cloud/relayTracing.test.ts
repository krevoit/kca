import { assert, it } from "@effect/vitest";
import * as RelayTracing from "@t3tools/shared/relayTracing";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { FetchHttpClient } from "effect/http";

import { layerHeadlessRelayClient, layerServerRelayBroker } from "./relayTracing.ts";

it.effect("relay clients never attach a trace exporter", () =>
  Effect.gen(function* () {
    for (const layer of [layerHeadlessRelayClient, layerServerRelayBroker]) {
      const tracer = yield* Effect.service(RelayTracing.RelayClientTracer).pipe(
        Effect.provide(layer.pipe(Layer.provide(FetchHttpClient.layer))),
      );
      assert.isTrue(Option.isNone(tracer));
    }
  }),
);
