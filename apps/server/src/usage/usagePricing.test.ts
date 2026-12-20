import { describe, expect, it } from "@effect/vitest";
import type { UsageSpeed } from "@t3tools/provider-core/server/usage";
import {
  builtinRateTable,
  cacheSavingsUsd,
  createOverrideRateTable,
  lookupRate,
  parseRateTable,
  priceUsageWithCacheSavings,
  priceUsage,
  sameRateTable,
  withBuiltinRates,
} from "./usagePricing.ts";

const rate = (input: number, cacheRead?: number) => ({
  input_cost_per_token: input,
  output_cost_per_token: input * 5,
  ...(cacheRead === undefined ? {} : { cache_read_input_token_cost: cacheRead }),
});

describe("usage pricing", () => {
  const totals = {
    uncachedInputTokens: 1_000_000,
    cachedInputTokens: 1_000_000,
    cacheCreationTokens: 1_000_000,
    outputTokens: 1_000_000,
    reasoningTokens: 500_000,
  };
  const record = (
    model: string,
    reportedCostUsd: number | null = null,
    speed: UsageSpeed = "standard",
  ) => ({
    model,
    totals,
    reportedCostUsd,
    speed,
  });

  it("keeps cache savings unknown when the cache read price is unpublished", () => {
    const unpublished = parseRateTable({ "example-model": rate(1e-6) });
    const fullPrice = parseRateTable({ "example-model": rate(1e-6, 1e-6) });
    expect(priceUsageWithCacheSavings(unpublished, record("example-model", 2))).toMatchObject({
      costUsd: 2,
      cacheSavingsUsd: null,
    });
    expect(priceUsageWithCacheSavings(unpublished, record("example-model"))).toMatchObject({
      costUsd: 8,
      cacheSavingsUsd: null,
    });
    expect(priceUsageWithCacheSavings(fullPrice, record("example-model")).cacheSavingsUsd).toBe(0);
    expect(sameRateTable(unpublished, fullPrice)).toBe(false);
  });

  it("merges aliases that differ only in whether the cache read price is published", () => {
    for (const document of [
      { "provider-a/mixed": rate(1e-6), "provider-b/mixed": rate(1e-6, 1e-6) },
      { "provider-b/mixed": rate(1e-6, 1e-6), "provider-a/mixed": rate(1e-6) },
    ]) {
      expect(priceUsageWithCacheSavings(parseRateTable(document), record("mixed"))).toMatchObject({
        costUsd: 8,
        costSource: "modelPriced",
        cacheSavingsUsd: null,
      });
    }
  });

  it("uses custom token rates ahead of public and provider-reported costs", () => {
    const table = parseRateTable({ "example-model": rate(1) });
    const overrides = createOverrideRateTable({
      "example-model": {
        inputCostPerMillionTokens: 2,
        outputCostPerMillionTokens: 8,
        cacheReadCostPerMillionTokens: 0.5,
        cacheWriteCostPerMillionTokens: 3,
      },
    });

    for (const reportedCostUsd of [null, 99]) {
      expect(priceUsage(table, record("example-model", reportedCostUsd), overrides)).toMatchObject({
        costUsd: 13.5,
        costSource: "modelPriced",
      });
    }
    expect(cacheSavingsUsd(table, record("example-model"), overrides)).toBe(1.5);
  });

  it("falls back to estimates for negative costs but respects a reported zero", () => {
    const table = parseRateTable({ "example-model": rate(1e-6) });
    expect(priceUsage(table, record("example-model", -1))).toEqual(
      priceUsage(table, record("example-model")),
    );
    expect(priceUsage(table, record("unknown-model", -1))).toMatchObject({
      costUsd: 0,
      costSource: "unpriced",
    });
    expect(priceUsage(table, record("example-model", 0))).toMatchObject({
      costUsd: 0,
      costSource: "providerReported",
    });
  });

  it("splits cost by category and prices the speed premium", () => {
    const table = parseRateTable({
      "claude-opus-5-5": {
        ...rate(4e-6, 4e-7),
        cache_creation_input_token_cost: 5e-6,
        provider_specific_entry: { fast: 2 },
      },
    });
    const split = (input: number, cacheRead: number, cacheWrite: number, output: number) => ({
      input: expect.closeTo(input),
      cacheRead: expect.closeTo(cacheRead),
      cacheWrite: expect.closeTo(cacheWrite),
      output: expect.closeTo(output),
    });

    expect(priceUsage(table, record("claude-opus-5-5", null, "fast"))).toEqual({
      costUsd: expect.closeTo(58.8),
      costSource: "modelPriced",
      categoryCostUsd: split(8, 0.8, 10, 40),
      speedPremiumUsd: expect.closeTo(29.4),
    });
    expect(priceUsage(table, record("claude-opus-5-5", 29.4, "fast"))).toEqual({
      costUsd: 29.4,
      costSource: "providerReported",
      categoryCostUsd: split(4, 0.4, 5, 20),
      speedPremiumUsd: expect.closeTo(14.7),
    });
    expect(priceUsage(table, record("unknown-model", 29.4, "fast"))).toMatchObject({
      costUsd: 29.4,
      categoryCostUsd: null,
      speedPremiumUsd: 0,
    });
  });

  it("prices Codex priority and ultrafast requests at their published tier rates", () => {
    const table = parseRateTable({
      "gpt-6-astra": {
        ...rate(1e-5, 1e-6),
        input_cost_per_token_priority: 2e-5,
        output_cost_per_token_priority: 1e-4,
        cache_read_input_token_cost_priority: 2e-6,
        input_cost_per_token_ultrafast: 6e-5,
        output_cost_per_token_ultrafast: 3e-4,
      },
      "gpt-6-sol": rate(2e-6, 2e-7),
    });
    const cost = (model: string, speed: UsageSpeed) =>
      priceUsage(table, record(model, null, speed)).costUsd;
    const standard = cost("gpt-6-astra", "standard");

    expect(cost("gpt-6-astra", "fast")).toBeCloseTo(2 * standard);
    expect(cost("gpt-6-astra", "ultrafast")).toBeCloseTo(6 * standard);
    expect(cacheSavingsUsd(table, record("gpt-6-astra", null, "ultrafast"))).toBeCloseTo(
      6 * cacheSavingsUsd(table, record("gpt-6-astra")),
    );
    expect(cost("gpt-6-sol", "ultrafast")).toBe(cost("gpt-6-sol", "standard"));
  });

  it("prices a request above the model's long-context threshold at its above-tier rates", () => {
    const table = parseRateTable({
      "claude-haiku-5-5": {
        input_cost_per_token: 1e-6,
        output_cost_per_token: 5e-6,
        cache_read_input_token_cost: 1e-7,
        cache_creation_input_token_cost: 1.25e-6,
        input_cost_per_token_above_100k_tokens: 2e-6,
        output_cost_per_token_above_100k_tokens: 7.5e-6,
        cache_read_input_token_cost_above_100k_tokens: 2e-7,
        cache_creation_input_token_cost_above_100k_tokens: 2.5e-6,
      },
      "gpt-6-sol": {
        ...rate(2e-6, 2e-7),
        input_cost_per_token_priority: 4e-6,
        output_cost_per_token_priority: 2e-5,
        cache_read_input_token_cost_priority: 4e-7,
        input_cost_per_token_above_272k_tokens_priority: 8e-6,
        output_cost_per_token_above_272k_tokens_priority: 3e-5,
        cache_read_input_token_cost_above_272k_tokens_priority: 8e-7,
      },
    });
    const longRequest = (
      model: string,
      speed: UsageSpeed,
      totals: { uncached: number; cacheRead: number; cacheWrite: number; output: number },
    ) => ({
      model,
      speed,
      reportedCostUsd: null,
      totals: {
        uncachedInputTokens: totals.uncached,
        cachedInputTokens: totals.cacheRead,
        cacheCreationTokens: totals.cacheWrite,
        outputTokens: totals.output,
        reasoningTokens: 0,
      },
    });

    // The Claude prompt is input + cache read + cache write: 120K, above the 100K tier.
    expect
      .soft(
        priceUsage(
          table,
          longRequest("claude-haiku-5-5", "standard", {
            uncached: 10_000,
            cacheRead: 100_000,
            cacheWrite: 10_000,
            output: 1_000,
          }),
        ).costUsd,
      )
      .toBeCloseTo(10_000 * 2e-6 + 100_000 * 2e-7 + 10_000 * 2.5e-6 + 1_000 * 7.5e-6, 12);
    expect(
      priceUsage(
        table,
        longRequest("gpt-6-sol", "fast", {
          uncached: 20_000,
          cacheRead: 280_000,
          cacheWrite: 0,
          output: 1_000,
        }),
      ).costUsd,
    ).toBeCloseTo(20_000 * 8e-6 + 280_000 * 8e-7 + 1_000 * 3e-5, 12);
  });

  it("treats tables as equal only when every key, alias, speed, cache rate and tier matches", () => {
    const opus = {
      ...rate(5e-6, 5e-7),
      cache_creation_input_token_cost: 6.25e-6,
      cache_creation_input_token_cost_above_1hr: 1e-5,
      input_cost_per_token_priority: 1e-5,
      output_cost_per_token_priority: 5e-5,
      input_cost_per_token_above_200k_tokens: 1e-5,
      output_cost_per_token_above_200k_tokens: 3.75e-5,
      input_cost_per_token_above_200k_tokens_priority: 2e-5,
      output_cost_per_token_above_200k_tokens_priority: 7.5e-5,
    };
    const shared = rate(2e-6, 2e-7);
    const base = {
      "anthropic/claude-opus-5-5": opus,
      "vertex_ai/claude-opus-5-5": opus,
      "vertex_ai/shared-model": shared,
      "bedrock/shared-model": shared,
      "gpt-6-sol": rate(2e-6),
    };
    const {
      input_cost_per_token_above_200k_tokens: _input,
      output_cost_per_token_above_200k_tokens: _output,
      input_cost_per_token_above_200k_tokens_priority: _priorityInput,
      output_cost_per_token_above_200k_tokens_priority: _priorityOutput,
      ...untiered
    } = opus;
    const { "vertex_ai/claude-opus-5-5": _vertex, ...withoutVertex } = base;
    const table = parseRateTable(base);

    expect(
      sameRateTable(table, parseRateTable(Object.fromEntries(Object.entries(base).toReversed()))),
    ).toBe(true);
    for (const changed of [
      withoutVertex,
      { ...base, "bedrock/shared-model": rate(2.5e-6, 2e-7) },
      {
        ...base,
        "anthropic/claude-opus-5-5": { ...opus, cache_creation_input_token_cost_above_1hr: 1.2e-5 },
      },
      { ...base, "gpt-6-sol": { ...rate(2e-6), cache_read_input_token_cost: 2e-7 } },
      { ...base, "anthropic/claude-opus-5-5": { ...opus, output_cost_per_token_priority: 6e-5 } },
      {
        ...base,
        "anthropic/claude-opus-5-5": {
          ...opus,
          input_cost_per_token_ultrafast: 3e-5,
          output_cost_per_token_ultrafast: 1.5e-4,
        },
      },
      {
        ...base,
        "anthropic/claude-opus-5-5": {
          ...opus,
          output_cost_per_token_above_200k_tokens_priority: 8e-5,
        },
      },
      {
        ...base,
        "anthropic/claude-opus-5-5": {
          ...untiered,
          input_cost_per_token_above_272k_tokens: 1e-5,
          output_cost_per_token_above_272k_tokens: 3.75e-5,
        },
      },
    ]) {
      expect(sameRateTable(table, parseRateTable(changed))).toBe(false);
    }
  });

  it("prices a bracketed context-tier variant at the base model's rate", () => {
    const table = parseRateTable({ "claude-fable-5-1": rate(1e-5, 2.5e-7) });

    expect(lookupRate(table, "claude-fable-5-1[1m]")).toEqual(
      lookupRate(table, "claude-fable-5-1"),
    );
    expect(lookupRate(table, "anthropic/Claude-Fable-5-1[1m]")).toBeNull();
  });

  it("adds a bare alias when every qualified entry has the same rate", () => {
    const table = parseRateTable({
      "provider-a/example-model": rate(1),
      "provider-b/example-model": rate(1),
    });

    expect(lookupRate(table, "example-model")).toEqual(
      lookupRate(table, "provider-a/example-model"),
    );
  });

  it("prices a name LiteLLM lists only as alias_of at its target's rate", () => {
    const table = parseRateTable({
      "gemini/gemini-4-helium": { alias_of: "gemini/gemini-helium" },
      "gemini/gemini-helium": rate(1.5e-6, 1.5e-7),
    });

    const target = lookupRate(table, "gemini/gemini-helium");
    expect(target).not.toBeNull();
    expect(lookupRate(table, "gemini/gemini-4-helium")).toEqual(target);
    expect(lookupRate(table, "gemini-4-helium")).toEqual(target);
  });

  it("leaves a bare name unpriced when an alias points at one of its conflicting entries", () => {
    const table = parseRateTable({
      "provider-a/example-model": rate(1),
      "provider-b/example-model": rate(2),
      "provider-c/example-model": { alias_of: "provider-a/example-model" },
    });

    expect(lookupRate(table, "provider-c/example-model")).toEqual(
      lookupRate(table, "provider-a/example-model"),
    );
    expect(lookupRate(table, "example-model")).toBeNull();
  });

  it("prices contributor-tier Muse Spark models at API rates", () => {
    const table = withBuiltinRates(parseRateTable({}));

    // 1M tokens each at $0.10 in / $0.20 out / $0.002 cached / $0.10 creation.
    const priced = priceUsage(table, record("muse-spark-1.3-contributor"));
    expect(priced.costSource).toBe("modelPriced");
    expect(priced.costUsd).toBeCloseTo(0.1 + 0.002 + 0.1 + 0.2, 12);
    expect(priceUsage(table, record("muse-spark-1.2-contributor"))?.costSource).toBe("modelPriced");
    expect(cacheSavingsUsd(table, record("muse-spark-1.3-contributor"))).toBeCloseTo(
      1_000_000 * ((0.1 - 0.002) / 1_000_000),
      12,
    );
  });

  it("lets fetched rates win over built-in ones", () => {
    const table = withBuiltinRates(parseRateTable({ "muse-spark-1.3-contributor": rate(7) }));

    expect(lookupRate(table, "muse-spark-1.3-contributor")?.inputCostPerToken).toBe(7);
    expect(builtinRateTable().get("muse-spark-1.3-contributor")?.inputCostPerToken).toBe(
      0.1 / 1_000_000,
    );
  });

  it("prices first-party models at their published rates without a fetched table", () => {
    const table = withBuiltinRates(parseRateTable({}));
    const perMillion = (model: string) => {
      const found = lookupRate(table, model);
      return (
        found && {
          input: found.inputCostPerToken * 1_000_000,
          output: found.outputCostPerToken * 1_000_000,
          cacheRead: (found.cacheReadCostPerToken ?? found.inputCostPerToken) * 1_000_000,
          cacheWrite: found.cacheCreationCostPerToken * 1_000_000,
          cacheWrite1h: found.cacheCreation1hCostPerToken * 1_000_000,
        }
      );
    };
    const close = (value: Record<string, number> | null, expected: Record<string, number>) => {
      expect(value).not.toBeNull();
      for (const [key, rate] of Object.entries(expected)) expect(value![key]).toBeCloseTo(rate, 9);
    };

    close(perMillion("claude-opus-5-5"), {
      input: 4,
      output: 20,
      cacheRead: 0.2,
      cacheWrite: 5,
      cacheWrite1h: 8,
    });
    close(perMillion("claude-sonnet-5-5[1m]"), { input: 2, output: 10, cacheRead: 0.1 });
    close(perMillion("claude-fable-5-2"), { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 });
    close(perMillion("claude-opus-4-1-20250805"), { input: 15, output: 75, cacheRead: 1.5 });
    close(perMillion("gpt-5.5"), { input: 5, output: 30, cacheRead: 0.5, cacheWrite: 5 });
    close(perMillion("gemini-4-carbon"), { input: 4, output: 20, cacheRead: 0.2 });
    close(perMillion("grok-4.7"), { input: 2, output: 6, cacheRead: 0.5 });
    close(perMillion("muse-spark-1.3"), { input: 1.25, output: 4.25, cacheRead: 0.15 });

    // Fast mode doubles Opus 5.5; 1M of each category is $4 + $0.20 + $5 + $20 standard.
    const fast = priceUsage(table, record("claude-opus-5-5", null, "fast"));
    expect(fast.costUsd).toBeCloseTo(2 * 29.2, 9);
    expect(fast.speedPremiumUsd).toBeCloseTo(29.2, 9);

    // A 3M-token prompt crosses Haiku 5.5's 100K tier, which bills every category at 5x.
    expect(priceUsage(table, record("claude-haiku-5-5")).costUsd).toBeCloseTo(
      5 * (0.1 + 0.01 + 0.125 + 0.5),
      9,
    );
    // GPT long context doubles input rates and adds half to output.
    expect(priceUsage(table, record("gpt-6.1-sol")).costUsd).toBeCloseTo(
      2 * (2 + 0.1 + 2) + 1.5 * 10,
      9,
    );
  });

  it("prices free-tier models at their paid counterpart's rate", () => {
    const table = withBuiltinRates(parseRateTable({ "deepseek-v4-flash": rate(1) }));

    expect(lookupRate(table, "muse-spark-1.3-contributor-free")).toEqual(
      lookupRate(table, "muse-spark-1.3-contributor"),
    );
    expect(lookupRate(table, "deepseek-v4-flash-free")).toEqual(
      lookupRate(table, "deepseek-v4-flash"),
    );

    // Same 1M-token totals as the contributor test: $0.402, not $0.00.
    const priced = priceUsage(table, record("muse-spark-1.3-contributor-free"));
    expect(priced.costSource).toBe("modelPriced");
    expect(priced.costUsd).toBeCloseTo(0.1 + 0.002 + 0.1 + 0.2, 12);
  });

  it("prefers an explicit free-tier rate over the paid fallback", () => {
    const table = parseRateTable({
      "example-model": rate(1),
      "example-model-free": rate(9),
    });

    expect(lookupRate(table, "example-model-free")?.inputCostPerToken).toBe(9);
    expect(lookupRate(table, "other-model-free")).toBeNull();
  });

  it("prices aliased models at their target's rate, including the free variant", () => {
    const table = parseRateTable({
      "zai/glm-5.3-flash": {
        input_cost_per_token: 0.15e-6,
        output_cost_per_token: 0.5e-6,
        cache_read_input_token_cost: 0.03e-6,
      },
    });

    // x-preview-f is served free through OpenCode; both spellings price at
    // GLM 5.3 Flash rates rather than showing unpriced.
    expect(lookupRate(table, "x-preview-f")).toEqual(lookupRate(table, "zai/glm-5.3-flash"));
    expect(lookupRate(table, "x-preview-f-free")).toEqual(lookupRate(table, "zai/glm-5.3-flash"));

    const priced = priceUsage(table, record("x-preview-f-free"));
    expect(priced.costSource).toBe("modelPriced");
    // 1M tokens each at $0.15 in / $0.50 out / $0.03 cached / $0.15 creation.
    expect(priced.costUsd).toBeCloseTo(0.15 + 0.03 + 0.15 + 0.5, 12);
  });

  it("prefers an explicit entry over a rate alias", () => {
    const table = parseRateTable({
      "zai/glm-5.3-flash": rate(2),
      "x-preview-f-free": rate(9),
    });

    expect(lookupRate(table, "x-preview-f-free")?.inputCostPerToken).toBe(9);
  });

  it("keeps unpriceable names unpriced even with a free-tier suffix", () => {
    const table = withBuiltinRates(parseRateTable({}));

    expect(lookupRate(table, "sonnet-free")).toBeNull();
    expect(lookupRate(table, "free")).toBeNull();
    expect(lookupRate(table, "muse-spark-1.3-contributor-free")).not.toBeNull();
  });

  it("keeps a priced entry's bare name when aliases of it point at other prices", () => {
    const table = parseRateTable({
      "fireworks_ai/routers/kimi-latest": rate(2e-6),
      "azure_ai/kimi-latest": { alias_of: "azure_ai/kimi-k3" },
      "azure_ai/kimi-k3": rate(3e-6),
      "together_ai/kimi-latest": { alias_of: "together_ai/kimi-k3" },
      "together_ai/kimi-k3": rate(4e-6),
    });

    expect(lookupRate(table, "kimi-latest")).toEqual(
      lookupRate(table, "fireworks_ai/routers/kimi-latest"),
    );
    expect(lookupRate(table, "azure_ai/kimi-latest")).toEqual(
      lookupRate(table, "azure_ai/kimi-k3"),
    );
  });

  it("prices a bare name at the model maker's rate when a reseller marks it up", () => {
    const reseller = { "kyma/gemini-4-argon": rate(5.4e-6) };
    const makers = {
      "gemini/gemini-4-argon": rate(2e-6, 1e-7),
      "vertex_ai/gemini-4-argon": rate(2e-6, 1e-7),
    };

    for (const document of [
      { ...reseller, ...makers },
      { ...makers, ...reseller },
    ]) {
      const table = parseRateTable(document);
      expect(lookupRate(table, "gemini-4-argon")).toEqual(
        lookupRate(table, "gemini/gemini-4-argon"),
      );
    }
  });

  it("prices Z.AI, Moonshot and MiniMax bare names at the maker's rate when resellers disagree", () => {
    const resellers = {
      "kyma/glm-5.3": rate(1.178e-6),
      "together_ai/zai-org/GLM-5.3": rate(1.26e-6),
      "kyma/kimi-k3.1-pro": rate(2.7e-6),
      "azure_ai/kimi-k3.1-pro": rate(2.3e-6),
      "kyma/minimax-m3.1-flash": rate(2.025e-7),
      "refuseless/minimax-m3.1-flash": rate(5e-8),
    };
    const makers = {
      "zai/glm-5.3": rate(1.4e-6),
      "moonshot/kimi-k3.1-pro": rate(2e-6),
      "minimax/MiniMax-M3.1-Flash": rate(1.5e-7),
    };

    for (const document of [
      { ...resellers, ...makers },
      { ...makers, ...resellers },
    ]) {
      const table = parseRateTable(document);
      expect(lookupRate(table, "glm-5.3")).toEqual(lookupRate(table, "zai/glm-5.3"));
      expect(lookupRate(table, "kimi-k3.1-pro")).toEqual(
        lookupRate(table, "moonshot/kimi-k3.1-pro"),
      );
      expect(lookupRate(table, "minimax-m3.1-flash")).toEqual(
        lookupRate(table, "minimax/MiniMax-M3.1-Flash"),
      );
    }
  });
});
