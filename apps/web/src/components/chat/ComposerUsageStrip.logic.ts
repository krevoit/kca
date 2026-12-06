import type {
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import {
  type LimitPace,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";

import { nextPoolReset, resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

const STRIP_DRIVERS = new Set<string>(["claudeAgent", "codex"]);

export function showsComposerUsage(driver: string): boolean {
  return STRIP_DRIVERS.has(driver);
}

export interface StripWindow {
  readonly id: string;
  readonly label: string;
  readonly left: number;
  readonly pace: LimitPace | null;
  readonly timeLeft: number | null;
  readonly resetsAt: number | null;
  readonly resetsAtIso: string | null;
  readonly accounts: number;
}

export function stripWindows(
  providerInstanceId: ProviderInstanceId | null,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): readonly StripWindow[] {
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  if (resolved === null) return [];
  if (resolved.kind === "pool") {
    return resolved.windows.map((window) => {
      const next = nextPoolReset(window, now);
      return {
        id: window.id,
        label: window.label,
        left: window.remainingPercent,
        pace: window.pace,
        timeLeft: window.paceRemainingPercent,
        resetsAt: next?.at ?? null,
        resetsAtIso: next?.member.window.resetsAt ?? null,
        accounts: window.members.length,
      };
    });
  }
  if (resolved.limits.needsUsageAccess || limitsNotice(resolved.limits) !== null) return [];
  return resolved.limits.windows.map((window) => {
    const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
    return {
      id: window.id,
      label: window.label,
      left: remainingPercent(window),
      pace: paceOf(window, now),
      timeLeft: paceRemainingPercent(window, now),
      resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
      resetsAtIso: window.resetsAt ?? null,
      accounts: 1,
    };
  });
}
