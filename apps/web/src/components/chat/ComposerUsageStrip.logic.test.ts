import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { showsComposerUsage, stripWindows } from "./ComposerUsageStrip.logic";

const now = Date.parse("2026-10-30T12:00:00.000Z");
const checkedAt = "2026-10-30T11:59:00.000Z";
const instanceId = ProviderInstanceId.make("claudeAgent");

function claude(usageLimits: ServerProviderUsageLimits): ServerProvider {
  return {
    instanceId,
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt,
    models: [],
    slashCommands: [],
    skills: [],
    usageLimits,
  };
}

describe("stripWindows", () => {
  it("reads each window as room left with its reset and pace", () => {
    const provider = claude({
      checkedAt,
      windows: [
        {
          id: "five_hour",
          kind: "session",
          label: "5h",
          usedPercent: 42,
          windowDurationMins: 300,
          resetsAt: "2026-10-30T14:00:00.000Z",
        },
        { id: "seven_day", kind: "weekly", label: "Week", usedPercent: 18 },
      ],
    });
    const windows = stripWindows(instanceId, null, [provider], [], now);
    expect(windows.map(({ label, left }) => [label, left])).toEqual([
      ["5h", 58],
      ["Week", 82],
    ]);
    expect(windows[0]?.resetsAt).toBe(Date.parse("2026-10-30T14:00:00.000Z"));
    expect(windows[0]?.timeLeft).toBe(40);
    expect(windows[0]?.pace).toBe("under");
  });

  it("shows nothing when limits are unavailable or need access", () => {
    const unavailable = claude({ checkedAt, windows: [], unavailable: { reason: "unsupported" } });
    expect(stripWindows(instanceId, null, [unavailable], [], now)).toEqual([]);
    const access = claude({ checkedAt, windows: [], needsUsageAccess: true });
    expect(stripWindows(instanceId, null, [access], [], now)).toEqual([]);
  });
});

it("covers Claude and Codex only", () => {
  expect(showsComposerUsage("claudeAgent")).toBe(true);
  expect(showsComposerUsage("codex")).toBe(true);
  expect(showsComposerUsage("cursor")).toBe(false);
});
