// oxlint-disable effecttsgo/global-date -- A fixed instant keeps calendar-window assertions deterministic.
import { describe, expect, it } from "vite-plus/test";
import type { UsageSource } from "@t3tools/contracts";

import {
  USAGE_ALL_TIME_SINCE_DAY,
  enumeratePeriods,
  formatMonthShort,
  formatTokens,
  formatUsd,
  makeAllTimeWindow,
  makeWindow,
  rollUpDailyTotals,
  usagePeriodFor,
  usageSourceMessages,
} from "./usageFormat.ts";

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
});

describe("token formatting", () => {
  it("uses the app language's decimal separator and keeps English unchanged", () => {
    expect([1_500, 1_250_000, 12_300, 999_999].map((n) => formatTokens(n))).toEqual([
      "1.50K",
      "1.25M",
      "12.3K",
      "1M",
    ]);
    expect([1_500, 1_250_000, 12_300, 999_999].map((n) => formatTokens(n, "de"))).toEqual([
      "1,50K",
      "1,25M",
      "12,3K",
      "1M",
    ]);
  });
});

describe("hourly usage formatting", () => {
  it("builds an exact minute-aligned 24-hour request", () => {
    const window = makeWindow(1, new Date("2026-08-11T12:37:42.123Z"), "hour");

    expect(window.resolution).toBe("hour");
    expect(window.sinceTime).toBe("2026-08-10T12:37:00.000Z");
    expect(window.untilTime).toBe("2026-08-11T12:37:00.000Z");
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
