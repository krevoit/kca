import { afterEach, expect, it, vi } from "@effect/vitest";
import { withRelayClientTracing } from "@t3tools/shared/relayTracing";
import * as Effect from "effect/Effect";
// Load the runtime's module graph once at collection, outside the per-test timeout;
// the case re-evaluates it from that cache after vi.resetModules().
import "./runtime";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("never exports relay spans, even with relay OTLP credentials in the build", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_URL", "https://telemetry.example.test/v1/traces");
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_DATASET", "relay-test");
  vi.stubEnv("VITE_RELAY_OTLP_TRACES_TOKEN", "test-token");
  vi.stubGlobal("window", { desktopBridge: { getRelayTelemetryEnabled: () => true } });
  const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", fetchFn);
  const { runtime: freshRuntime } = await import("./runtime");

  try {
    await freshRuntime.runPromise(
      Effect.void.pipe(Effect.withSpan("relay.first-operation"), withRelayClientTracing),
    );
  } finally {
    await freshRuntime.dispose();
  }

  expect(fetchFn).not.toHaveBeenCalled();
});
