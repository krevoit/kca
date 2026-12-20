import {
  AuthDiagnosticsReadScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type UsageLimitSourceSnapshots,
  type UsageSessionCost,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { type LimitPace } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useGT, useLocale, useMessages } from "gt-react";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import type { ReactNode } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { showsComposerUsage, stripWindows, type StripWindow } from "./ComposerUsageStrip.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

function toneClass(left: number, kind: "bg" | "text"): string | null {
  if (left <= 10) return kind === "bg" ? "bg-error" : "text-error-foreground";
  if (left <= 20) return kind === "bg" ? "bg-warning" : "text-warning-foreground";
  return null;
}

/** Plan limits and session cost for Claude and Codex threads, under the composer. */
export function ComposerUsageStrip({
  environmentId,
  nativeSessionId,
  providerInstanceId,
  model,
  providers,
  sources,
  contextWindow,
}: {
  readonly environmentId: EnvironmentId;
  /** The provider's own session id; the server totals its transcript into a cost. */
  readonly nativeSessionId: string | null;
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
}) {
  const nowMinute = useNowMinute();
  const canReadCost = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const now = Date.parse(`${nowMinute}:00Z`);
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!provider || !showsComposerUsage(provider.driver)) return null;
  const windows = stripWindows(providerInstanceId, model, providers, sources, now);
  const reported = contextWindow?.cost ?? null;
  const sessionId = reported === null && canReadCost ? nativeSessionId : null;
  if (windows.length === 0 && reported === null && sessionId === null) return null;

  return (
    <div
      data-composer-usage-strip
      className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 px-3 pt-1.5 text-xs text-muted-foreground"
    >
      {windows.map((window) => (
        <LimitItem key={window.id} window={window} now={now} />
      ))}
      {reported !== null && contextWindow !== null ? (
        <CostItem amount={reported.amount} currency={reported.currency} usage={contextWindow} />
      ) : sessionId !== null ? (
        <ScannedSessionCost environmentId={environmentId} sessionId={sessionId} />
      ) : null}
    </div>
  );
}

function StripTooltip({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  return (
    <Tooltip>
      {trigger}
      <TooltipPopup side="top" sideOffset={6}>
        <div className="flex flex-col gap-0.5 text-xs">{children}</div>
      </TooltipPopup>
    </Tooltip>
  );
}

function LimitItem({ window, now }: { readonly window: StripWindow; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const { left, label } = window;
  const resetIn =
    window.resetsAt !== null && window.resetsAt > now
      ? formatDuration(window.resetsAt - now, m)
      : null;
  const details = [
    window.pace && window.timeLeft !== null
      ? `${m(PACE_LABEL[window.pace])} · ${gt`${{ timeLeft: window.timeLeft }}% of the window left`}`
      : null,
    resetIn !== null && window.resetsAtIso !== null
      ? gt`Resets in ${{ duration: resetIn }} · ${{ time: formatUpcomingTimestamp(window.resetsAtIso, timestampFormat, now, undefined, m) }}`
      : null,
  ].filter((detail) => detail !== null);
  const fillTone = toneClass(left, "bg");
  return (
    <StripTooltip
      trigger={
        <TooltipTrigger
          render={
            <Link
              to="/usage"
              aria-label={gt`${{ label }}: ${{ left }}% left`}
              className="inline-flex items-center gap-1.5 rounded-md outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <span className="max-w-24 truncate">{label}</span>
          <span className="relative h-[3px] w-12 rounded-full bg-muted-foreground/25">
            {left > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  fillTone ?? "bg-foreground/70",
                )}
                style={{ width: `max(${left}%, 3px)` }}
              />
            ) : null}
            {window.timeLeft !== null ? (
              <span
                aria-hidden
                className="absolute -top-[2px] h-[7px] w-px -translate-x-1/2 bg-foreground/60"
                style={{ left: `clamp(0.5px, ${window.timeLeft}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
          <span className={cn("tabular-nums", toneClass(left, "text"))}>{left}%</span>
          {resetIn !== null && left <= 20 ? (
            <span className="tabular-nums">· {resetIn}</span>
          ) : null}
        </TooltipTrigger>
      }
    >
      <span className="text-foreground">
        {window.accounts > 1
          ? gt`${{ label }}: ${{ left }}% left across ${{ accounts: window.accounts }} accounts`
          : gt`${{ label }}: ${{ left }}% left`}
      </span>
      {details.map((detail) => (
        <span key={detail} className="text-muted-foreground">
          {detail}
        </span>
      ))}
      <span className="text-muted-foreground">{gt`Open usage`}</span>
    </StripTooltip>
  );
}

function ScannedSessionCost({
  environmentId,
  sessionId,
}: {
  readonly environmentId: EnvironmentId;
  readonly sessionId: string;
}) {
  const result = useAtomValue(
    serverEnvironment.usageSessionCosts({ environmentId, input: { sessionIds: [sessionId] } }),
  );
  const session = AsyncResult.getOrElse(result, () => null)?.sessions.find(
    (entry) => entry.sessionId === sessionId,
  );
  if (session === undefined || session.records === 0) return null;
  return <CostItem amount={session.costUsd} currency="USD" scanned={session} />;
}

function useFormattedAmount(amount: number, currency: string): string {
  const locale = useLocale();
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: amount < 1 ? 3 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function CostItem({
  amount: rawAmount,
  currency,
  usage,
  scanned,
}: {
  readonly amount: number;
  readonly currency: string;
  readonly usage?: ContextWindowSnapshot;
  readonly scanned?: UsageSessionCost;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const amount = useFormattedAmount(rawAmount, currency);
  const tokens = (value: number | null | undefined) =>
    value == null ? null : formatContextWindowTokens(value, locale);
  const rows = scanned
    ? [
        gt`Input: ${{ tokens: tokens(scanned.totals.uncachedInputTokens) }}`,
        gt`Cache reads: ${{ tokens: tokens(scanned.totals.cachedInputTokens) }}`,
        scanned.totals.cacheCreationTokens > 0
          ? gt`Cache writes: ${{ tokens: tokens(scanned.totals.cacheCreationTokens) }}`
          : null,
        gt`Output: ${{ tokens: tokens(scanned.totals.outputTokens) }}`,
        scanned.models.length > 0 ? gt`Models: ${{ models: scanned.models.join(", ") }}` : null,
        scanned.unpricedRecords > 0
          ? gt`${{ count: scanned.unpricedRecords }} requests have no known price`
          : null,
      ]
    : [
        usage?.totalProcessedTokens != null
          ? gt`${{ tokens: tokens(usage.totalProcessedTokens) }} tokens processed`
          : null,
        usage?.inputTokens != null ? gt`Input: ${{ tokens: tokens(usage.inputTokens) }}` : null,
        usage?.cachedInputTokens != null
          ? gt`Cache reads: ${{ tokens: tokens(usage.cachedInputTokens) }}`
          : null,
        usage?.outputTokens != null ? gt`Output: ${{ tokens: tokens(usage.outputTokens) }}` : null,
      ];
  const details = rows.filter((row) => row !== null);
  return (
    <StripTooltip
      trigger={
        <TooltipTrigger
          render={
            <Link
              to="/usage"
              aria-label={gt`Session cost: ${{ amount }}`}
              className="ms-auto inline-flex items-center gap-1 rounded-md outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <span>{gt({ context: "cost of the current agent session" })`Session`}</span>
          <span className="font-medium text-foreground/80 tabular-nums">{amount}</span>
        </TooltipTrigger>
      }
    >
      <span className="text-foreground">{gt`Session cost: ${{ amount }}`}</span>
      <span className="text-muted-foreground">
        {scanned
          ? gt`Estimated at API list prices from this session's transcript. Plan usage is not billed this way.`
          : gt`Reported by the provider for this agent session.`}
      </span>
      {details.map((row) => (
        <span key={row} className="text-muted-foreground">
          {row}
        </span>
      ))}
      <span className="text-muted-foreground">{gt`Open usage`}</span>
    </StripTooltip>
  );
}
