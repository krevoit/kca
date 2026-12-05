// @effect-diagnostics globalDate:off -- A fixed instant keeps calendar-window assertions deterministic.
import { describe, expect, it, vi } from "vite-plus/test";
import type { UsageSource } from "@t3tools/contracts";

import {
  USAGE_ALL_TIME_SINCE_DAY,
  enumeratePeriods,
  formatDateTimeShort,
  formatHourShort,
  formatMonthShort,
  formatPercent,
  formatTokens,
  formatUsd,
  makeAllTimeWindow,
  makeWindow,
  rollUpDailyTotals,
  usagePeriodFor,
  usageSourceMessages,
} from "./usageFormat.ts";
import { usageSourceMessages as localizedUsageSourceMessages } from "./usageFormatCopy.ts";

describe("formatUsd", () => {
  it("renders whole dollars and cents with two decimals", () => {
    expect(formatUsd(12.5)).toBe("$12.50");
    expect(formatUsd(0)).toBe("$0.00");
  });

  it("keeps sub-cent spend visible instead of rounding to zero", () => {
    expect(formatUsd(0.0021)).toBe("$0.0021");
    // Below four-decimal precision there is nothing honest left to show.
    expect(formatUsd(0.00002)).toBe("$0.00");
  });
});

function malformedSource(count: number, overrides: Partial<UsageSource> = {}): UsageSource {
  return {
    fingerprint: {
      hostId: "demo-host",
      provider: "codex",
      resolvedHomePath: "/demo/codex",
      volumeId: "demo-volume",
    },
    status: "partial",
    scannedFiles: 1,
    skippedFiles: 0,
    malformedRecords: count,
    distinctSessions: 1,
    message: `${count} malformed or inconsistent usage record(s) were skipped; usage may be incomplete.`,
    ...overrides,
  };
}

describe("usage source messages", () => {
  it("combines different skipped-record counts into one warning", () => {
    const codex = malformedSource(1);
    const claude = malformedSource(11, {
      fingerprint: { ...codex.fingerprint, provider: "claude", resolvedHomePath: "/demo/claude" },
    });

    expect(usageSourceMessages([codex, claude])).toEqual([
      "12 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });

  it.each([
    { first: 1, second: 1, total: 2 },
    { first: 1, second: 11, total: 12 },
  ])(
    "combines hosts reporting $first and $second skipped records once per source",
    ({ first, second, total }) => {
      const source = malformedSource(first);
      const otherHost = malformedSource(second, {
        fingerprint: { ...source.fingerprint, hostId: "other-demo-host" },
      });

      expect(usageSourceMessages([source, source, otherHost, otherHost])).toEqual([
        `${total} malformed or inconsistent usage record(s) were skipped; usage may be incomplete.`,
      ]);
      expect(usageSourceMessages([source, source])).toEqual([
        `${first} malformed or inconsistent usage record(s) were skipped; usage may be incomplete.`,
      ]);
      expect(usageSourceMessages([otherHost, otherHost])).toEqual([
        `${second} malformed or inconsistent usage record(s) were skipped; usage may be incomplete.`,
      ]);
    },
  );

  it("keeps different machines with the same hostname and home path distinct", () => {
    const source = malformedSource(1);
    const otherMachine = malformedSource(11, {
      fingerprint: { ...source.fingerprint, volumeId: "other-demo-volume" },
    });

    expect(usageSourceMessages([source, otherMachine])).toEqual([
      "12 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });

  it("uses the largest count when connected environments report the same source", () => {
    const source = malformedSource(1);

    expect(usageSourceMessages([source, malformedSource(11), source])).toEqual([
      "11 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });

  describe("shared Windows and WSL warning counts", () => {
    const windows = malformedSource(3, {
      fingerprint: {
        hostId: "MainPC",
        provider: "claude",
        resolvedHomePath: "C:\\Users\\user\\.claude\\projects",
        volumeId: "1280555009:3659174697951285",
        physicalSourceId: "physical-claude-projects",
      },
    });
    const wsl = malformedSource(3, {
      fingerprint: {
        ...windows.fingerprint,
        resolvedHomePath: "/mnt/c/Users/user/.claude/projects",
        volumeId: "112:3659174697951287",
      },
    });

    it("counts the same malformed records once across Windows and WSL", () => {
      for (const sources of [
        [windows, wsl],
        [wsl, windows],
      ]) {
        expect(usageSourceMessages(sources)).toEqual([
          "3 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
        ]);
      }
    });

    it("keeps sources distinct without a shared alias or with different providers", () => {
      const { physicalSourceId: _omitted, ...legacy } = wsl.fingerprint;
      for (const fingerprint of [
        legacy,
        { ...wsl.fingerprint, physicalSourceId: "other-directory" },
        { ...wsl.fingerprint, provider: "codex" as const },
      ]) {
        expect(usageSourceMessages([windows, { ...wsl, fingerprint }])).toEqual([
          "6 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
        ]);
      }
    });
  });

  it("retains other diagnostics beside the combined warning", () => {
    const source = malformedSource(1);
    const readFailure = "2 transcript path(s) could not be read; usage may be incomplete.";
    const cursor = malformedSource(0, {
      fingerprint: { ...source.fingerprint, provider: "cursor" },
      status: "ok",
      message: "Cursor history is limited to the last 30 days.",
    });

    expect(
      usageSourceMessages([
        { ...source, message: `${readFailure} ${source.message}` },
        { ...source, malformedRecords: 0, message: readFailure },
        cursor,
      ]),
    ).toEqual([
      readFailure,
      cursor.message,
      "1 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });

  it("includes cached diagnostics when a transcript directory is missing", () => {
    const source = malformedSource(1);
    const missing = malformedSource(2, {
      fingerprint: { ...source.fingerprint, hostId: "other-demo-host" },
      status: "missing",
      scannedFiles: 0,
      skippedFiles: 1,
      distinctSessions: 0,
      message:
        "No transcript directory on this environment. 2 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    });

    expect(usageSourceMessages([source, missing, missing])).toEqual([
      "No transcript directory on this environment.",
      "3 malformed or inconsistent usage record(s) were skipped; usage may be incomplete.",
    ]);
  });

  it("omits empty missing sources and healthy sources", () => {
    expect(
      usageSourceMessages([
        malformedSource(0, { status: "missing" }),
        malformedSource(1, { status: "ok" }),
      ]),
    ).toEqual([]);
    expect(usageSourceMessages([])).toEqual([]);
  });
});

describe("hourly usage formatting", () => {
  it("keeps requested zones separate when formatting repeated calls", () => {
    const instant = "2026-08-11T12:37:00.000Z";
    for (const zone of ["UTC", "America/New_York", "Asia/Kathmandu", "UTC"]) {
      expect(formatHourShort(instant, zone)).toBe(
        new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric" }).format(
          new Date(instant),
        ),
      );
    }
    expect(() => formatHourShort(instant, "Etc/Unknown")).toThrow(RangeError);
    expect(formatHourShort("invalid", "UTC")).toBe("invalid");
  });

  it("disambiguates repeated hours during a fall-back transition", () => {
    expect(formatHourShort("2026-11-01T05:37:00.000Z", "America/New_York")).toBe("1 AM EDT");
    expect(formatHourShort("2026-11-01T06:37:00.000Z", "America/New_York")).toBe("1 AM EST");
    expect(formatHourShort("2026-11-01T05:37:00.000Z", "America/New_York", false)).toBe(
      "01:00 EDT",
    );
    expect(formatHourShort("2026-11-01T06:37:00.000Z", "America/New_York", false)).toBe(
      "01:00 EST",
    );
  });

  it("uses a 12-hour clock in locales that default to 24-hour", () => {
    const instant = "2026-11-24T18:03:00.000Z";
    for (const locale of ["fr", "de", "es"]) {
      expect(formatHourShort(instant, "UTC", true, locale)).not.toContain("18");
    }
    expect(formatDateTimeShort(instant, "UTC", true, "fr")).not.toContain("18");
    expect(formatHourShort(instant, "UTC", false, "es")).toBe("18:00");
  });

  it("builds an exact minute-aligned 24-hour request", () => {
    const window = makeWindow(1, new Date("2026-08-11T12:37:42.123Z"), "hour");

    expect(window.resolution).toBe("hour");
    expect(window.sinceTime).toBe("2026-08-10T12:37:00.000Z");
    expect(window.untilTime).toBe("2026-08-11T12:37:00.000Z");
  });

  it("degrades an unknown resolved zone to UTC instead of crashing", () => {
    const resolved = new Intl.DateTimeFormat().resolvedOptions();
    const resolvedOptions = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockReturnValue({ ...resolved, timeZone: "Etc/Unknown" });

    try {
      const now = new Date("2026-08-11T12:37:42.123Z");

      expect(makeWindow(1, now, "hour").timeZone).toBe("UTC");
      expect(makeWindow(30, now).timeZone).toBe("UTC");
    } finally {
      resolvedOptions.mockRestore();
    }
  });
});

describe("long usage spans", () => {
  it("builds a daily all-time window that ends today", () => {
    const now = new Date("2026-08-11T12:37:42.123Z");
    const window = makeAllTimeWindow(now);

    expect(window.sinceDay).toBe(USAGE_ALL_TIME_SINCE_DAY);
    expect(window.untilDay).toBe(makeWindow(30, now).untilDay);
    expect(window.resolution).toBe("day");
    expect(window.sinceTime).toBeUndefined();
  });

  it("keeps the fixed windows daily and groups longer spans into weeks or months", () => {
    expect(usagePeriodFor("2026-05-14", "2026-08-11")).toBe("day");
    expect(usagePeriodFor("2026-03-01", "2026-08-11")).toBe("week");
    expect(usagePeriodFor("2024-01-15", "2026-08-11")).toBe("month");
    expect(usagePeriodFor(USAGE_ALL_TIME_SINCE_DAY, "2026-08-11")).toBe("month");
  });

  it("lists ISO weeks and calendar months covering the span", () => {
    // 2026-08-11 is a Tuesday; its week starts Monday 2026-08-10.
    expect(enumeratePeriods("2026-07-29", "2026-08-11", "week")).toEqual([
      "2026-07-27",
      "2026-08-03",
      "2026-08-10",
    ]);
    expect(enumeratePeriods("2025-11-30", "2026-02-01", "month")).toEqual([
      "2025-11-01",
      "2025-12-01",
      "2026-01-01",
      "2026-02-01",
    ]);
    // A 26-year sentinel span stays a few hundred points instead of ~9,700 days.
    expect(enumeratePeriods(USAGE_ALL_TIME_SINCE_DAY, "2026-08-11", "month")).toHaveLength(320);
  });

  it("sums daily totals into the period that contains each day", () => {
    const day = (date: string, codex: number, claude: number) => ({
      day: date,
      costUsd: codex + claude,
      totalTokens: (codex + claude) * 10,
      byProvider: new Map([
        ["codex" as const, { costUsd: codex, totalTokens: codex * 10 }],
        ["claude" as const, { costUsd: claude, totalTokens: claude * 10 }],
      ]),
    });
    const months = rollUpDailyTotals(
      [day("2026-01-30", 1, 2), day("2026-01-31", 3, 0), day("2026-02-02", 5, 1)],
      "month",
    );

    expect(months.map((entry) => [entry.day, entry.costUsd, entry.totalTokens])).toEqual([
      ["2026-01-01", 6, 60],
      ["2026-02-01", 6, 60],
    ]);
    expect(months[0]?.byProvider.get("codex")).toEqual({ costUsd: 4, totalTokens: 40 });
    expect(rollUpDailyTotals(months, "day")).toBe(months);
  });

  it("formats a month with its year", () => {
    expect(formatMonthShort("2026-03-01")).toBe("Mar 2026");
    expect(formatMonthShort("2026-03-17")).toBe("Mar 2026");
  });
});

describe("percent formatting", () => {
  it("keeps a share short of the whole below 100%", () => {
    expect(formatPercent(0.9996)).toBe(">99.9%");
    expect(formatPercent(0.999)).toBe("99.9%");
    expect(formatPercent(1)).toBe("100.0%");
    expect(formatPercent(0)).toBe("0.0%");
    expect(formatPercent(0.0004)).toBe("<0.1%");
  });

  it("follows the requested locale", () => {
    expect(formatPercent(0.125, 1, "en")).toBe("12.5%");
    expect(formatPercent(0.125, 1, "fr")).toMatch(/^12,5\s%$/);
    expect(formatPercent(0.0004, 1, "fr")).toMatch(/^<0,1\s%$/);
    expect(formatPercent(0.9996, 1, "de")).toMatch(/^>99,9\s%$/);
  });
});

describe("token formatting", () => {
  it("moves to the next unit when rounding reaches it", () => {
    expect(formatTokens(999_999)).toBe("1M");
    expect(formatTokens(999_999_999)).toBe("1B");
    expect(formatTokens(-999_999)).toBe("-1M");
  });
});

describe("localized usage source messages", () => {
  it("uses singular and plural copy for skipped malformed records", () => {
    expect(localizedUsageSourceMessages([malformedSource(1)])).toEqual([
      "1 malformed or inconsistent usage record was skipped; usage may be incomplete.",
    ]);
    expect(localizedUsageSourceMessages([malformedSource(2)])).toEqual([
      "2 malformed or inconsistent usage records were skipped; usage may be incomplete.",
    ]);
  });
});
