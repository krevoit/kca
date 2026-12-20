# Privacy and diagnostics

KCA Code sends no telemetry. No usage events, traces, metrics, logs, crash reports, or identifiers
leave your machine or devices for an analytics or diagnostics service, and there is nothing to opt
out of. `T3CODE_TELEMETRY_ENABLED`, `DO_NOT_TRACK`, the OTLP environment variables, and a managed
policy's `"telemetry"` limit have no effect.

## Local diagnostics

Traces and logs stay on the machine that wrote them. See **Settings → Maintenance → Diagnostics**
and [Diagnostics](./diagnostics.md). On mobile, **Settings → Diagnostics** keeps a local startup
crash log you can copy and share yourself.

## Agent feedback

**Settings → Maintenance → Agent feedback** lets agents write reports about KCA Code problems.
Reports are kept on this machine only and are never sent; inspect them with
`kca feedback list [--json]`.

## Agent activity for mobile notifications

**Settings → Sharing & access → Publish agent activity** sends project and thread titles, model
names, and turn status through the T3 Connect relay so your phone can show
[notifications and live activities](./mobile-notifications.md). This is part of T3 Connect, not
telemetry. Turn it off on the host if you don't want it.
