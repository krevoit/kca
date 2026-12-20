import type {
  UsageCategoryCost,
  UsageCostSource,
  UsageModelPriceOverride,
  UsageTokenTotals,
} from "@t3tools/contracts";

import type { UsageRecord, UsageSpeed } from "@t3tools/provider-core/server/usage";

export interface TokenRates {
  readonly inputCostPerToken: number;
  readonly outputCostPerToken: number;
  /** Null when unpublished; cost estimation falls back to input pricing while savings stay unknown. */
  readonly cacheReadCostPerToken: number | null;
  readonly cacheCreationCostPerToken: number;
  /** Cache writes with a 1-hour TTL; the 5-minute rate when unpublished. */
  readonly cacheCreation1hCostPerToken: number;
}

interface SpeedRates extends TokenRates {
  readonly fast: TokenRates | null;
  readonly ultrafast: TokenRates | null;
}

/** A request whose prompt exceeds `thresholdTokens` bills every token at this tier. */
interface ContextTier {
  readonly thresholdTokens: number;
  readonly rate: SpeedRates;
}

/** Omits LiteLLM's flex and batches variants, which transcripts do not record. */
export interface ModelRate extends SpeedRates {
  /** Sorted by descending threshold. */
  readonly contextTiers: readonly ContextTier[];
}

export type RateTable = ReadonlyMap<string, ModelRate>;

export function createOverrideRateTable(
  overrides: Readonly<Record<string, UsageModelPriceOverride>>,
): RateTable {
  return new Map(
    Object.entries(overrides).map(([model, prices]) => {
      const cacheCreationCostPerToken =
        (prices.cacheWriteCostPerMillionTokens ?? prices.inputCostPerMillionTokens) / 1_000_000;
      return [
        model.trim(),
        {
          inputCostPerToken: prices.inputCostPerMillionTokens / 1_000_000,
          outputCostPerToken: prices.outputCostPerMillionTokens / 1_000_000,
          cacheReadCostPerToken:
            (prices.cacheReadCostPerMillionTokens ?? prices.inputCostPerMillionTokens) / 1_000_000,
          cacheCreationCostPerToken,
          cacheCreation1hCostPerToken: cacheCreationCostPerToken,
          fast: null,
          ultrafast: null,
          contextTiers: [],
        },
      ];
    }),
  );
}

type LiteLlmEntry = Readonly<Record<string, unknown>>;

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// Missing cache write rates fall back to input pricing (1-hour to 5-minute); an unpublished cache read rate stays null.
function readTokenRates(
  entry: LiteLlmEntry,
  suffix: string,
  standard?: TokenRates,
  outputFallback?: number,
): TokenRates | null {
  const input = finiteNumber(entry[`input_cost_per_token${suffix}`]);
  const output = finiteNumber(entry[`output_cost_per_token${suffix}`]) ?? outputFallback ?? null;
  if (input === null || output === null) return null;
  const cacheWriteRate = (
    name: string,
    field: "cacheCreationCostPerToken" | "cacheCreation1hCostPerToken",
    fallback = input,
  ) =>
    finiteNumber(entry[`${name}${suffix}`]) ??
    (standard !== undefined && standard.inputCostPerToken > 0
      ? (standard[field] / standard.inputCostPerToken) * input
      : fallback);
  const cacheReadCostPerToken =
    finiteNumber(entry[`cache_read_input_token_cost${suffix}`]) ??
    (standard !== undefined &&
    standard.cacheReadCostPerToken !== null &&
    standard.inputCostPerToken > 0
      ? (standard.cacheReadCostPerToken / standard.inputCostPerToken) * input
      : null);
  const cacheCreationCostPerToken = cacheWriteRate(
    "cache_creation_input_token_cost",
    "cacheCreationCostPerToken",
  );
  return {
    inputCostPerToken: input,
    outputCostPerToken: output,
    cacheReadCostPerToken,
    cacheCreationCostPerToken,
    cacheCreation1hCostPerToken: cacheWriteRate(
      "cache_creation_input_token_cost_above_1hr",
      "cacheCreation1hCostPerToken",
      cacheCreationCostPerToken,
    ),
  };
}

function scaleTokenRates(rates: TokenRates, multiple: number): TokenRates {
  return {
    inputCostPerToken: rates.inputCostPerToken * multiple,
    outputCostPerToken: rates.outputCostPerToken * multiple,
    cacheReadCostPerToken:
      rates.cacheReadCostPerToken === null ? null : rates.cacheReadCostPerToken * multiple,
    cacheCreationCostPerToken: rates.cacheCreationCostPerToken * multiple,
    cacheCreation1hCostPerToken: rates.cacheCreation1hCostPerToken * multiple,
  };
}

function fastMultiplier(entry: LiteLlmEntry): number | null {
  const specific = entry["provider_specific_entry"];
  if (typeof specific !== "object" || specific === null) return null;
  const fast = finiteNumber((specific as Record<string, unknown>)["fast"]);
  return fast !== null && fast > 0 ? fast : null;
}

function readSpeedRates(entry: LiteLlmEntry, standard: TokenRates, suffix = ""): SpeedRates {
  const multiple = fastMultiplier(entry);
  return {
    ...standard,
    fast:
      multiple === null
        ? readTokenRates(entry, `${suffix}_priority`, standard)
        : scaleTokenRates(standard, multiple),
    ultrafast: readTokenRates(entry, `${suffix}_ultrafast`, standard),
  };
}

const CONTEXT_TIER_INPUT_KEY =
  /^input_cost_per_token_above_(\d{1,7})k_tokens(?:_priority|_ultrafast)?$/;

// Fields a tier omits fall back to base rates, so a priority-only tier still prices standard requests at base.
function readContextTiers(entry: LiteLlmEntry, base: TokenRates): ContextTier[] {
  const thresholds = new Set<string>();
  for (const key of Object.keys(entry)) {
    const match = CONTEXT_TIER_INPUT_KEY.exec(key);
    if (match !== null) thresholds.add(match[1]!);
  }
  return [...thresholds]
    .map((threshold) => {
      const suffix = `_above_${threshold}k_tokens`;
      const standard = readTokenRates(entry, suffix, base, base.outputCostPerToken) ?? base;
      return {
        thresholdTokens: Number(threshold) * 1_000,
        rate: readSpeedRates(entry, standard, suffix),
      };
    })
    .toSorted((a, b) => b.thresholdTokens - a.thresholdTokens);
}

// LiteLLM prefixes for the model makers' own APIs; their price beats a cloud's or reseller's for a bare name.
const FIRST_PARTY_PROVIDERS = new Set([
  "anthropic",
  "deepseek",
  "gemini",
  "meta",
  "minimax",
  "mistral",
  "moonshot",
  "openai",
  "xai",
  "zai",
]);

/** Drops models missing input or output rates to avoid understating cost. */
export function parseRateTable(document: unknown): RateTable {
  const table = new Map<string, ModelRate>();
  if (typeof document !== "object" || document === null) return table;

  const aliasTargets = new Map<string, string>();
  for (const [name, raw] of Object.entries(document as Record<string, unknown>)) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as LiteLlmEntry;
    const key = normalizeRateKey(name);
    if (key.length === 0) continue;
    const standard = readTokenRates(entry, "");
    if (standard === null) {
      const target = entry["alias_of"];
      if (typeof target === "string") aliasTargets.set(key, normalizeRateKey(target));
      continue;
    }
    table.set(key, {
      ...readSpeedRates(entry, standard),
      contextTiers: readContextTiers(entry, standard),
    });
  }
  addBareNames(table);

  // Aliases come after priced entries so they cannot void or replace a bare name a priced entry already supplies.
  const aliases = new Map<string, ModelRate>();
  for (const [key, target] of aliasTargets) {
    if (table.has(key)) continue;
    let next: string | undefined = target;
    // Bounded so a cyclic alias_of chain cannot loop forever.
    for (let hops = 0; next !== undefined && hops <= aliasTargets.size; hops++) {
      const rate = table.get(next);
      if (rate !== undefined) {
        aliases.set(key, rate);
        break;
      }
      next = aliasTargets.get(next);
    }
  }
  for (const [key, rate] of aliases) table.set(key, rate);
  addBareNames(table);

  return table;
}

function addBareNames(table: Map<string, ModelRate>) {
  const aliasCandidates = new Map<string, { rate: ModelRate | null; firstParty: boolean }>();
  for (const [key, rate] of table) {
    const slash = key.indexOf("/");
    const alias = slash === -1 ? bedrockBaseModelName(key) : bareModelName(key);
    if (alias.length === 0 || alias === key || table.has(alias)) continue;
    const firstParty = slash !== -1 && FIRST_PARTY_PROVIDERS.has(key.slice(0, slash));
    const held = aliasCandidates.get(alias);
    if (held === undefined || (firstParty && !held.firstParty)) {
      aliasCandidates.set(alias, { rate, firstParty });
    } else if (held.rate !== null && firstParty === held.firstParty) {
      aliasCandidates.set(alias, { rate: mergeAliasRate(held.rate, rate), firstParty });
    }
  }
  for (const [alias, { rate }] of aliasCandidates) {
    if (rate !== null) table.set(alias, rate);
  }
}

function sameTokenRates(a: TokenRates | null, b: TokenRates | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.inputCostPerToken === b.inputCostPerToken &&
    a.outputCostPerToken === b.outputCostPerToken &&
    a.cacheReadCostPerToken === b.cacheReadCostPerToken &&
    a.cacheCreationCostPerToken === b.cacheCreationCostPerToken &&
    a.cacheCreation1hCostPerToken === b.cacheCreation1hCostPerToken
  );
}

interface BuiltinRate {
  readonly models: ReadonlyArray<string>;
  readonly input: number;
  readonly output: number;
  /** Unpublished cache rates fall back to the input rate, and a 1-hour write to the 5-minute one. */
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  readonly cacheWrite1h?: number;
  /** Multiples of every rate, including any context tier. */
  readonly fast?: number;
  readonly ultrafast?: number;
  /** A request whose prompt exceeds `aboveTokens` pays these multiples; cache rates follow input. */
  readonly longContext?: {
    readonly aboveTokens: number;
    readonly input: number;
    readonly output: number;
  };
}

// Anthropic bills 5-minute cache writes at 1.25x input and 1-hour writes at 2x.
function claude(
  models: ReadonlyArray<string>,
  input: number,
  output: number,
  cacheRead: number,
  extra: Pick<BuiltinRate, "fast" | "longContext"> = {},
): BuiltinRate {
  return {
    models,
    input,
    output,
    cacheRead,
    cacheWrite: input * 1.25,
    cacheWrite1h: input * 2,
    ...extra,
  };
}

const OPENAI_LONG_CONTEXT = { aboveTokens: 272_000, input: 2, output: 1.5 } as const;
const GROK_LONG_CONTEXT = { aboveTokens: 200_000, input: 2, output: 2 } as const;

// First-party list prices (USD/MTok) for when the LiteLLM table is unavailable or lacks a model;
// fetched rates win. Sources: platform.claude.com/docs/en/about-claude/pricing,
// developers.openai.com/api/docs/pricing, aistudio.google.com/docs/pricing,
// docs.grok.com/docs/models, dev.meta.ai/docs/pricing-rate-limits.
const BUILTIN_RATES_PER_MILLION: ReadonlyArray<BuiltinRate> = [
  claude(["claude-fable-5-2", "claude-mythos-5-2"], 8, 40, 0.2, { fast: 2 }),
  claude(["claude-fable-5-1", "claude-mythos-5-1"], 10, 50, 0.25),
  claude(["claude-fable-5", "claude-mythos-5"], 10, 50, 1),
  claude(["claude-opus-5-5"], 4, 20, 0.2, { fast: 2 }),
  claude(["claude-opus-5"], 5, 25, 0.5, { fast: 2 }),
  claude(
    [
      "claude-opus-4-8",
      "claude-opus-4-7",
      "claude-opus-4-6",
      "claude-opus-4-5",
      "claude-opus-4-5-20251101",
    ],
    5,
    25,
    0.5,
  ),
  claude(
    ["claude-opus-4-1", "claude-opus-4-1-20250805", "claude-opus-4-0", "claude-opus-4-20250514"],
    15,
    75,
    1.5,
  ),
  claude(["claude-sonnet-5-5"], 2, 10, 0.1),
  claude(["claude-sonnet-5"], 2, 10, 0.2),
  claude(
    [
      "claude-sonnet-4-6",
      "claude-sonnet-4-5",
      "claude-sonnet-4-5-20250929",
      "claude-sonnet-4-0",
      "claude-sonnet-4-20250514",
    ],
    3,
    15,
    0.3,
  ),
  claude(["claude-haiku-5-5"], 0.1, 0.5, 0.01, {
    longContext: { aboveTokens: 100_000, input: 5, output: 5 },
  }),
  claude(["claude-haiku-4-5", "claude-haiku-4-5-20251001"], 1, 5, 0.1),

  {
    models: ["gpt-6-astra"],
    input: 10,
    cacheRead: 1,
    output: 50,
    fast: 2,
    ultrafast: 6,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6.2-astra"],
    input: 8,
    cacheRead: 0.4,
    output: 40,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6.1-sol"],
    input: 2,
    cacheRead: 0.1,
    output: 10,
    fast: 2,
    ultrafast: 6,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6.2-sol"],
    input: 2,
    cacheRead: 0.1,
    output: 10,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6-sol"],
    input: 2,
    cacheRead: 0.2,
    output: 10,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6.1-terra"],
    input: 1,
    cacheRead: 0.05,
    output: 5,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-6-luna"],
    input: 0.1,
    cacheRead: 0.01,
    output: 0.5,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.6-sol"],
    input: 5,
    cacheRead: 0.5,
    output: 30,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.6-terra"],
    input: 2,
    cacheRead: 0.2,
    output: 12,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.6-luna"],
    input: 0.2,
    cacheRead: 0.02,
    output: 1.2,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.5"],
    input: 5,
    cacheRead: 0.5,
    output: 30,
    fast: 2.5,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.4"],
    input: 2.5,
    cacheRead: 0.25,
    output: 15,
    fast: 2,
    longContext: OPENAI_LONG_CONTEXT,
  },
  {
    models: ["gpt-5.5-pro", "gpt-5.4-pro"],
    input: 30,
    output: 180,
    longContext: OPENAI_LONG_CONTEXT,
  },
  { models: ["gpt-5.4-mini"], input: 0.75, cacheRead: 0.075, output: 4.5, fast: 2 },
  { models: ["gpt-5.4-nano"], input: 0.2, cacheRead: 0.02, output: 1.25 },
  { models: ["gpt-5.3-codex", "gpt-5.2"], input: 1.75, cacheRead: 0.175, output: 14, fast: 2 },
  { models: ["gpt-5.2-pro"], input: 21, output: 168 },
  { models: ["gpt-5.1", "gpt-5"], input: 1.25, cacheRead: 0.125, output: 10, fast: 2 },
  { models: ["gpt-5-mini"], input: 0.25, cacheRead: 0.025, output: 2, fast: 1.8 },
  { models: ["gpt-5-nano"], input: 0.05, cacheRead: 0.005, output: 0.4 },
  { models: ["gpt-5-pro"], input: 15, output: 120 },

  // Gemini Priority is 1.8x Standard across the board.
  {
    models: ["gemini-4-carbon", "gemini-4-argon"],
    input: 4,
    cacheRead: 0.2,
    output: 20,
    fast: 1.8,
  },
  { models: ["gemini-4-neon"], input: 3, cacheRead: 0.15, output: 15, fast: 1.8 },
  { models: ["gemini-4-hydrogen"], input: 1.5, cacheRead: 0.075, output: 7.5, fast: 1.8 },
  {
    models: ["gemini-3.1-pro-preview", "gemini-3.1-pro-preview-customtools"],
    input: 2,
    cacheRead: 0.2,
    output: 12,
    fast: 1.8,
    longContext: { aboveTokens: 200_000, input: 2, output: 1.5 },
  },
  { models: ["gemini-3.5-flash-lite"], input: 0.3, cacheRead: 0.03, output: 2.5, fast: 1.8 },
  { models: ["gemini-3.1-flash-lite"], input: 0.25, cacheRead: 0.025, output: 1.5, fast: 1.8 },
  { models: ["gemini-3-flash-preview"], input: 0.5, cacheRead: 0.05, output: 3, fast: 1.8 },
  { models: ["gemini-2.5-flash-lite"], input: 0.1, cacheRead: 0.01, output: 0.4, fast: 1.8 },

  {
    models: ["grok-4.7", "grok-4.6"],
    input: 2,
    cacheRead: 0.5,
    output: 6,
    longContext: GROK_LONG_CONTEXT,
  },
  { models: ["grok-4.5"], input: 2, cacheRead: 0.3, output: 6, longContext: GROK_LONG_CONTEXT },
  {
    models: [
      "grok-4.3",
      "grok-4.20-0309-reasoning",
      "grok-4.20-0309-non-reasoning",
      "grok-4.20-multi-agent-0309",
    ],
    input: 1.25,
    cacheRead: 0.2,
    output: 2.5,
    longContext: GROK_LONG_CONTEXT,
  },

  { models: ["muse-wonder-1.0"], input: 4, cacheRead: 0.2, output: 20 },
  {
    models: ["muse-spark-1.1", "muse-spark-1.2", "muse-spark-1.3"],
    input: 1.25,
    cacheRead: 0.15,
    output: 4.25,
  },
  {
    models: ["muse-spark-1.2-contributor", "muse-spark-1.3-contributor"],
    input: 0.1,
    cacheRead: 0.002,
    output: 0.2,
  },
  {
    models: ["muse-ember-1.0"],
    input: 0.1,
    cacheRead: 0.004,
    output: 0.5,
    longContext: { aboveTokens: 200_000, input: 3, output: 3 },
  },
];

function builtinTokenRates(entry: BuiltinRate, inputMultiple = 1, outputMultiple = 1): TokenRates {
  const perToken = (perMillion: number, multiple: number) => (perMillion * multiple) / 1_000_000;
  const cacheWrite = entry.cacheWrite ?? entry.input;
  return {
    inputCostPerToken: perToken(entry.input, inputMultiple),
    outputCostPerToken: perToken(entry.output, outputMultiple),
    cacheReadCostPerToken: perToken(entry.cacheRead ?? entry.input, inputMultiple),
    cacheCreationCostPerToken: perToken(cacheWrite, inputMultiple),
    cacheCreation1hCostPerToken: perToken(entry.cacheWrite1h ?? cacheWrite, inputMultiple),
  };
}

function builtinSpeedRates(entry: BuiltinRate, standard: TokenRates): SpeedRates {
  return {
    ...standard,
    fast: entry.fast === undefined ? null : scaleTokenRates(standard, entry.fast),
    ultrafast: entry.ultrafast === undefined ? null : scaleTokenRates(standard, entry.ultrafast),
  };
}

export function builtinRateTable(): RateTable {
  const table = new Map<string, ModelRate>();
  for (const entry of BUILTIN_RATES_PER_MILLION) {
    const { longContext } = entry;
    const rate: ModelRate = {
      ...builtinSpeedRates(entry, builtinTokenRates(entry)),
      contextTiers:
        longContext === undefined
          ? []
          : [
              {
                thresholdTokens: longContext.aboveTokens,
                rate: builtinSpeedRates(
                  entry,
                  builtinTokenRates(entry, longContext.input, longContext.output),
                ),
              },
            ],
    };
    for (const model of entry.models) table.set(model, rate);
  }
  return table;
}

/** Layers the built-in rates under a fetched table without mutating either. */
export function withBuiltinRates(table: RateTable): RateTable {
  return new Map([...builtinRateTable(), ...table]);
}

function sameSpeedRates(a: SpeedRates, b: SpeedRates): boolean {
  return (
    sameTokenRates(a, b) &&
    sameTokenRates(a.fast, b.fast) &&
    sameTokenRates(a.ultrafast, b.ultrafast)
  );
}

function sameModelRate(a: ModelRate, b: ModelRate): boolean {
  return (
    sameSpeedRates(a, b) &&
    a.contextTiers.length === b.contextTiers.length &&
    a.contextTiers.every((tier, index) => {
      const other = b.contextTiers[index]!;
      return (
        tier.thresholdTokens === other.thresholdTokens && sameSpeedRates(tier.rate, other.rate)
      );
    })
  );
}

/** Whether two tables price every model, alias and speed identically, regardless of key order. */
export function sameRateTable(a: RateTable, b: RateTable): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [key, rate] of a) {
    const other = b.get(key);
    if (other === undefined || !sameModelRate(rate, other)) return false;
  }
  return true;
}

// Alias merging compares effective cache read prices so an omitted rate matches an explicit input-rate entry while keeping savings unknown.
function mergeTokenRates(a: TokenRates, b: TokenRates): TokenRates | null {
  if (
    a.inputCostPerToken !== b.inputCostPerToken ||
    a.outputCostPerToken !== b.outputCostPerToken ||
    (a.cacheReadCostPerToken ?? a.inputCostPerToken) !==
      (b.cacheReadCostPerToken ?? b.inputCostPerToken) ||
    a.cacheCreationCostPerToken !== b.cacheCreationCostPerToken ||
    a.cacheCreation1hCostPerToken !== b.cacheCreation1hCostPerToken
  ) {
    return null;
  }
  return {
    inputCostPerToken: a.inputCostPerToken,
    outputCostPerToken: a.outputCostPerToken,
    cacheReadCostPerToken:
      a.cacheReadCostPerToken === null || b.cacheReadCostPerToken === null
        ? null
        : a.cacheReadCostPerToken,
    cacheCreationCostPerToken: a.cacheCreationCostPerToken,
    cacheCreation1hCostPerToken: a.cacheCreation1hCostPerToken,
  };
}

// Resellers often omit speed and context tiers, so a missing tier fills from the other entry instead of conflicting.
function mergeSpeedRates(a: SpeedRates, b: SpeedRates): SpeedRates | null {
  const base = mergeTokenRates(a, b);
  if (base === null) return null;
  const fast =
    a.fast === null ? b.fast : b.fast === null ? a.fast : mergeTokenRates(a.fast, b.fast);
  if (a.fast !== null && b.fast !== null && fast === null) return null;
  const ultrafast =
    a.ultrafast === null
      ? b.ultrafast
      : b.ultrafast === null
        ? a.ultrafast
        : mergeTokenRates(a.ultrafast, b.ultrafast);
  if (a.ultrafast !== null && b.ultrafast !== null && ultrafast === null) return null;
  return { ...base, fast, ultrafast };
}

function mergeContextTiers(
  a: readonly ContextTier[],
  b: readonly ContextTier[],
): readonly ContextTier[] | null {
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  if (a.length !== b.length) return null;
  const merged: ContextTier[] = [];
  for (const [index, tier] of a.entries()) {
    const other = b[index]!;
    const rate = mergeSpeedRates(tier.rate, other.rate);
    if (tier.thresholdTokens !== other.thresholdTokens || rate === null) return null;
    merged.push({ thresholdTokens: tier.thresholdTokens, rate });
  }
  return merged;
}

function mergeAliasRate(a: ModelRate, b: ModelRate): ModelRate | null {
  const speeds = mergeSpeedRates(a, b);
  const contextTiers = mergeContextTiers(a.contextTiers, b.contextTiers);
  return speeds === null || contextTiers === null ? null : { ...speeds, contextTiers };
}

function promptTokens(totals: UsageTokenTotals): number {
  return totals.uncachedInputTokens + totals.cachedInputTokens + totals.cacheCreationTokens;
}

// A tier without the requested speed keeps the base tier's rate for that speed.
function ratesAt(
  rate: ModelRate,
  speed: UsageSpeed,
  totals: UsageTokenTotals,
  modelCalls?: number,
): TokenRates {
  // Tiers apply per request; a multi-call turn sums its calls, so compare the average.
  const prompt = promptTokens(totals) / Math.max(1, modelCalls ?? 1);
  const tier = rate.contextTiers.find((tier) => prompt > tier.thresholdTokens)?.rate;
  if (speed === "standard") return tier ?? rate;
  return tier?.[speed] ?? rate[speed] ?? tier ?? rate;
}

function normalizeRateKey(model: string): string {
  return model.trim().toLowerCase();
}

function bareModelName(key: string): string {
  const slash = key.lastIndexOf("/");
  return slash === -1 ? key : key.slice(slash + 1);
}

// Only Bedrock's base ID gives a bare alias; its regional (us., eu.) and GovCloud IDs carry markups.
function bedrockBaseModelName(key: string): string {
  return key.startsWith("anthropic.") ? key.slice("anthropic.".length) : key;
}

// Price Claude's bracketed context variants at the base tier, the only name the rate table knows.
function stripVariantSuffix(key: string): string {
  const bracket = key.indexOf("[");
  return bracket === -1 ? key : key.slice(0, bracket);
}

/**
 * Drops a `-free` free-tier suffix such as `muse-spark-1.3-contributor-free`.
 * Free-tier models report no usable rate of their own, so they price at their
 * paid counterpart's API rates rather than showing $0.00. Only a fallback:
 * an explicit table entry for the full `-free` name still wins.
 */
function stripFreeTierSuffix(key: string): string {
  return key.endsWith("-free") ? key.slice(0, -"-free".length) : key;
}

// Model IDs that price at another model's rate.
const MODEL_RATE_ALIASES: Readonly<Record<string, string>> = {
  "x-preview-f": "zai/glm-5.3-flash",
};

function resolveRateAlias(key: string): string {
  return MODEL_RATE_ALIASES[key] ?? key;
}

/**
 * Models we never price, regardless of the table.
 *
 * `<synthetic>` marks locally generated messages that were never billed. Bare
 * family names ("opus", "sonnet") are genuinely ambiguous across generations,
 * so we report them as unpriced instead of guessing a generation.
 */
const UNPRICEABLE_MODELS = new Set([
  "<synthetic>",
  "synthetic",
  "opus",
  "sonnet",
  "haiku",
  "fable",
]);

function isPriceableKey(key: string): boolean {
  const bareName = bareModelName(key);
  return bareName.length > 0 && !UNPRICEABLE_MODELS.has(bareName);
}

/**
 * Lookups per table, by raw model name. A scan prices every record twice
 * against a few dozen models, and tables are never mutated once built.
 */
const resolvedRates = new WeakMap<RateTable, Map<string, ModelRate | null>>();

export function lookupRate(table: RateTable, model: string): ModelRate | null {
  let resolved = resolvedRates.get(table);
  if (resolved === undefined) {
    resolved = new Map();
    resolvedRates.set(table, resolved);
  }
  let rate = resolved.get(model);
  if (rate === undefined) {
    rate = resolveRate(table, model);
    resolved.set(model, rate);
  }
  return rate;
}

/** A priceable model the table has no rate for; a newer table may list it. */
export function isUnlistedModel(table: RateTable, model: string): boolean {
  const bareName = bareModelName(stripVariantSuffix(normalizeRateKey(model)));
  return (
    bareName.length > 0 && !UNPRICEABLE_MODELS.has(bareName) && lookupRate(table, model) === null
  );
}

function resolveRate(table: RateTable, model: string): ModelRate | null {
  const key = stripVariantSuffix(normalizeRateKey(model));
  if (!isPriceableKey(key)) return null;
  const direct = table.get(key) ?? table.get(resolveRateAlias(key));
  if (direct !== undefined) return direct;
  const freeTierFallback = stripFreeTierSuffix(key);
  if (freeTierFallback === key || !isPriceableKey(freeTierFallback)) return null;
  return table.get(freeTierFallback) ?? table.get(resolveRateAlias(freeTierFallback)) ?? null;
}

export type PricedRecord = Pick<
  UsageRecord,
  | "model"
  | "rateModel"
  | "totals"
  | "cacheCreation1hTokens"
  | "speed"
  | "modelCalls"
  | "reportedCostUsd"
>;

function recordRate(table: RateTable, record: PricedRecord): ModelRate | null {
  const rate = record.rateModel === undefined ? null : lookupRate(table, record.rateModel);
  return rate ?? lookupRate(table, record.model);
}

export interface PricedUsage {
  readonly costUsd: number;
  readonly costSource: UsageCostSource;
  readonly categoryCostUsd: UsageCategoryCost | null;
  readonly speedPremiumUsd: number;
}

export interface PricedUsageWithSavings extends PricedUsage {
  readonly cacheSavingsUsd: number | null;
}

function costByCategory(record: PricedRecord, rates: TokenRates): UsageCategoryCost {
  const { totals } = record;
  const oneHour = Math.min(record.cacheCreation1hTokens ?? 0, totals.cacheCreationTokens);
  return {
    input: totals.uncachedInputTokens * rates.inputCostPerToken,
    cacheRead: totals.cachedInputTokens * (rates.cacheReadCostPerToken ?? rates.inputCostPerToken),
    cacheWrite:
      (totals.cacheCreationTokens - oneHour) * rates.cacheCreationCostPerToken +
      oneHour * rates.cacheCreation1hCostPerToken,
    output: totals.outputTokens * rates.outputCostPerToken,
  };
}

function sumCategories(cost: UsageCategoryCost): number {
  return cost.input + cost.cacheRead + cost.cacheWrite + cost.output;
}

function recordCacheSavingsUsd(record: PricedRecord, rates: TokenRates): number | null {
  return rates.cacheReadCostPerToken === null
    ? null
    : record.totals.cachedInputTokens * (rates.inputCostPerToken - rates.cacheReadCostPerToken);
}

/** Single-pass pricing and cache-savings calculation to avoid repeating rate resolution per record. */
export function priceUsageWithCacheSavings(
  table: RateTable,
  record: PricedRecord,
  overrides?: RateTable,
): PricedUsageWithSavings {
  const { model, totals, reportedCostUsd } = record;
  const override = overrides?.get(model.trim());
  const reported =
    override === undefined &&
    reportedCostUsd !== null &&
    reportedCostUsd >= 0 &&
    Number.isFinite(reportedCostUsd)
      ? reportedCostUsd
      : null;
  const unsplit = (
    costUsd: number,
    costSource: UsageCostSource,
    savings: number | null,
  ): PricedUsageWithSavings => ({
    costUsd,
    costSource,
    categoryCostUsd: null,
    speedPremiumUsd: 0,
    cacheSavingsUsd: savings,
  });
  const rate = override ?? recordRate(table, record);
  if (rate === null) {
    return reported === null
      ? unsplit(0, "unpriced", null)
      : unsplit(reported, "providerReported", null);
  }

  const effectiveRates = ratesAt(rate, record.speed, totals, record.modelCalls);
  const savings = recordCacheSavingsUsd(record, effectiveRates);
  const listCost = costByCategory(record, effectiveRates);
  const listCostUsd = sumCategories(listCost);
  if (reported !== null && listCostUsd <= 0) return unsplit(reported, "providerReported", savings);
  const premiumUsd =
    record.speed === "standard"
      ? 0
      : listCostUsd -
        sumCategories(costByCategory(record, ratesAt(rate, "standard", totals, record.modelCalls)));
  const scale = reported === null ? 1 : reported / listCostUsd;
  return {
    costUsd: reported ?? listCostUsd,
    costSource: reported === null ? "modelPriced" : "providerReported",
    categoryCostUsd: {
      input: listCost.input * scale,
      cacheRead: listCost.cacheRead * scale,
      cacheWrite: listCost.cacheWrite * scale,
      output: listCost.output * scale,
    },
    speedPremiumUsd: premiumUsd * scale,
    cacheSavingsUsd: savings,
  };
}

/** Reasoning tokens are already included in outputTokens; do not charge twice. */
export function priceUsage(
  table: RateTable,
  record: PricedRecord,
  overrides?: RateTable,
): PricedUsage {
  const { cacheSavingsUsd: _savings, ...priced } = priceUsageWithCacheSavings(
    table,
    record,
    overrides,
  );
  return priced;
}

export function cacheSavingsUsd(
  table: RateTable,
  record: PricedRecord,
  overrides?: RateTable,
): number {
  const rate = overrides?.get(record.model.trim()) ?? recordRate(table, record);
  if (rate === null) return 0;
  return (
    recordCacheSavingsUsd(record, ratesAt(rate, record.speed, record.totals, record.modelCalls)) ??
    0
  );
}
