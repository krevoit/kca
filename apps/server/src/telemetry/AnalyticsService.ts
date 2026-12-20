import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/**
 * KCA fork: product analytics are permanently off. The service keeps its shape so upstream call
 * sites compile, but nothing is collected, buffered, identified, or sent anywhere.
 */
export class AnalyticsService extends Context.Service<
  AnalyticsService,
  {
    /** Whether the event was queued to send; always false in this fork. */
    readonly record: (
      event: string,
      properties?: Readonly<Record<string, unknown>>,
      options?: { readonly anonymous?: boolean },
    ) => Effect.Effect<boolean>;

    readonly flush: Effect.Effect<void>;

    /** Upstream records install owners here; this fork never reads or sends them. */
    readonly recordOwners: (
      owners: ReadonlyArray<unknown>,
      observedBy: "server" | "client",
    ) => Effect.Effect<void>;
  }
>()("kca-code/telemetry/AnalyticsService") {
  static readonly layerTest = Layer.succeed(
    AnalyticsService,
    AnalyticsService.of({
      record: Effect.fn("AnalyticsService.record")(() => Effect.succeed(false)),
      flush: Effect.void,
      recordOwners: Effect.fn("AnalyticsService.recordOwners")(() => Effect.void),
    }),
  );
}

export const layer = AnalyticsService.layerTest;
