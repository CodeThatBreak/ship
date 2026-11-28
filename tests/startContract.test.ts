import { describe, expect, it } from "vitest";
import {
  parseStartContract,
  prefillStartContractValues,
  validateAgainstContract,
} from "@/modules/startContract/utils";
import type { StartContractField } from "@/modules/startContract/types";

describe("parseStartContract", () => {
  it("returns an empty list when config is missing or invalid", () => {
    expect(parseStartContract(undefined)).toEqual([]);
    expect(parseStartContract(null)).toEqual([]);
    expect(parseStartContract("nope")).toEqual([]);
  });

  it("parses declared fields from start node config", () => {
    expect(
      parseStartContract({
        contract: [{ key: "repo_id", type: "string", required: true }],
      }),
    ).toEqual([{ key: "repo_id", type: "string", required: true, label: undefined, default: undefined }]);
  });
});

describe("prefillStartContractValues", () => {
  const fields: StartContractField[] = [
    { key: "hello", type: "string", required: true, default: "default hello" },
    { key: "count", type: "number", required: false, default: 7 },
    { key: "enabled", type: "boolean", required: false, default: true },
    { key: "empty", type: "string", required: false },
  ];

  it("prefers non-empty recorded values and preserves false and zero", () => {
    expect(
      prefillStartContractValues(fields, {
        hello: "recorded hello",
        count: 0,
        enabled: false,
        empty: "",
      }),
    ).toEqual({ hello: "recorded hello", count: 0, enabled: false, empty: "" });
  });

  it("falls back to authored defaults, including false and zero", () => {
    const defaults: StartContractField[] = [
      { key: "count", type: "number", required: false, default: 0 },
      { key: "enabled", type: "boolean", required: false, default: false },
      { key: "hello", type: "string", required: true, default: "default hello" },
      { key: "empty", type: "string", required: false },
    ];

    expect(prefillStartContractValues(defaults, { hello: null, count: undefined })).toEqual({
      count: 0,
      enabled: false,
      hello: "default hello",
      empty: "",
    });
  });
});

describe("validateAgainstContract", () => {
  const fields: StartContractField[] = [
    { key: "count", type: "number", required: true },
    { key: "enabled", type: "boolean", required: false },
    { key: "meta", type: "object", required: false },
  ];

  it("coerces string form values into typed contract fields", () => {
    const result = validateAgainstContract(fields, {
      count: "42",
      enabled: "true",
      meta: '{"ok":1}',
    });
    expect(result).toEqual({
      ok: true,
      values: { count: 42, enabled: true, meta: { ok: 1 } },
    });
  });

  it("identifies a missing required field for inline form errors", () => {
    const result = validateAgainstContract(fields, { count: "" });
    expect(result).toMatchObject({ ok: false, fieldKey: "count" });
  });

  it("identifies a field with an invalid type for inline form errors", () => {
    const result = validateAgainstContract(fields, { count: "1", meta: "not-json" });
    expect(result).toMatchObject({ ok: false, fieldKey: "meta" });
  });

  it("rejects unknown payload keys", () => {
    const result = validateAgainstContract(fields, { count: "1", extra: "nope" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected failure");
    expect(result.error).toMatch(/outside the contract/);
  });
});
