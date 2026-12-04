import { describe, expect, it } from "vitest";

import { buildUsageSplit, formatShare } from "@/components/flows/panels/artifacts/utils/usageSplit";

describe("buildUsageSplit", () => {
  it("splits cache (read + write), uncached input and output, largest category first-rendered", () => {
    // prompt-total semantics: input 1500 covers the 1200 cached tokens
    const { total, rows } = buildUsageSplit({
      inputTokens: 1500,
      outputTokens: 300,
      cacheReadTokens: 800,
      cacheWriteTokens: 400,
    });
    expect(total).toBe(1800);
    expect(rows.map((r) => r.key)).toEqual(["cache", "input", "output"]);
    expect(rows.map((r) => r.tokens)).toEqual([1200, 300, 300]);
    expect(rows.map((r) => Math.round(r.pct))).toEqual([67, 17, 17]);
  });

  it("keeps API semantics (cache not part of input) unchanged", () => {
    const { total, rows } = buildUsageSplit({
      inputTokens: 139_000,
      outputTokens: 10_000,
      cacheReadTokens: 1_300_000,
      cacheWriteTokens: 0,
    });
    expect(total).toBe(1_449_000);
    expect(rows.map((r) => r.tokens)).toEqual([1_300_000, 139_000, 10_000]);
  });

  it("drops zero-token categories so no zero-width bar segment renders", () => {
    const { total, rows } = buildUsageSplit({
      inputTokens: 500,
      outputTokens: 100,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(total).toBe(600);
    expect(rows.map((r) => r.key)).toEqual(["input", "output"]);
  });

  it("yields a zero total with no rows when no tokens are recorded", () => {
    const { total, rows } = buildUsageSplit({
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
    expect(total).toBe(0);
    expect(rows).toEqual([]);
  });
});

describe("formatShare", () => {
  it("shows a tilde-estimate at or above one percent", () => {
    expect(formatShare(90.4)).toBe("~90%");
    expect(formatShare(1)).toBe("~1%");
  });

  it("shows <1% below the display threshold", () => {
    expect(formatShare(0.69)).toBe("<1%");
    expect(formatShare(0)).toBe("<1%");
  });
});
