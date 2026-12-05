# Product analytics

This fork (KCA Code) sends no telemetry. Nothing about usage, traces, metrics, logs, identity, or
crashes leaves the user's machine or devices for an analytics or observability endpoint. Keep it
that way when merging upstream, which does collect analytics.

Where upstream sends data, the fork cuts it at the export point and keeps the surrounding shapes,
so upstream merges stay small:

- [`AnalyticsService`](../../apps/server/src/telemetry/AnalyticsService.ts) is a permanent no-op:
  `record` answers `false` and nothing is buffered or sent. Upstream call sites (provider usage,
  feature usage, agent feedback) compile against it unchanged. There is no install id or owner
  identity.
- The server and desktop app never attach an OTLP exporter for traces, metrics, or logs, whatever
  the environment, desktop bootstrap, or saved settings say. Local trace files and the
  browser-trace collector behind `/api/observability/v1/traces` stay on the machine.
- Relay (T3 Connect) client tracing gets a `null` config on server, web, and mobile. The relay
  client itself is untouched, so pairing, remote access, and push keep working.
- The mobile app configures `expo-observe` with dispatching off on every start and points it at a
  non-resolving endpoint, so crash reports stay on the device.
- [Agent feedback](../../apps/server/src/feedback/FeedbackService.ts) is still stored locally, but
  delivery goes through the no-op `AnalyticsService`, so every report reads as not sent.

When an upstream merge adds a new sink (an analytics event transport, an exporter, a crash
reporter, an id sent off-device), neutralize it the same way rather than adding an opt-out.
