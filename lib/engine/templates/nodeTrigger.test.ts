import { describe, expect, it } from "vitest";
import { NODE_TRIGGER_TYPE, WAIT_FOR } from "../constants/triggers";
import { NodeTriggerError } from "./nodeTriggerError";
import { parseNodeTrigger } from "./nodeTrigger";

describe("parseNodeTrigger — canonical shapes", () => {
  it("accepts auto and defaults the approval gate off", () => {
    expect(parseNodeTrigger({ type: "auto" })).toEqual({
      type: NODE_TRIGGER_TYPE.AUTO,
      waitForApproval: false,
    });
  });

  it("accepts manual and defaults the approval gate off", () => {
    expect(parseNodeTrigger({ type: "manual" })).toEqual({
      type: NODE_TRIGGER_TYPE.MANUAL,
      waitForApproval: false,
    });
  });

  it("accepts debounced with minutes and wait_for", () => {
    expect(parseNodeTrigger({ type: "debounced", minutes: 5, wait_for: "comments" })).toEqual({
      type: NODE_TRIGGER_TYPE.DEBOUNCED,
      waitForApproval: false,
      waitFor: WAIT_FOR.COMMENTS,
      minutes: 5,
    });
  });

  it("defaults an absent type to auto (the store's write-time normalizer)", () => {
    expect(parseNodeTrigger({})).toEqual({ type: NODE_TRIGGER_TYPE.AUTO, waitForApproval: false });
  });

  it("normalizes wait_for_approval: true into the always-present gate", () => {
    expect(parseNodeTrigger({ type: "auto", wait_for_approval: true })).toEqual({
      type: NODE_TRIGGER_TYPE.AUTO,
      waitForApproval: true,
    });
  });

  it("keeps an explicit wait_for_approval: false off", () => {
    expect(parseNodeTrigger({ type: "manual", wait_for_approval: false })).toEqual({
      type: NODE_TRIGGER_TYPE.MANUAL,
      waitForApproval: false,
    });
  });

  it("carries wait_for beside the approval gate (migrated approval + event wait ordering)", () => {
    expect(parseNodeTrigger({ type: "manual", wait_for_approval: true, wait_for: "comments" })).toEqual({
      type: NODE_TRIGGER_TYPE.MANUAL,
      waitForApproval: true,
      waitFor: WAIT_FOR.COMMENTS,
    });
  });
});

describe("parseNodeTrigger — key-spelling drift", () => {
  it("accepts the camelCase waitFor spelling (runtime snapshots)", () => {
    expect(parseNodeTrigger({ type: "debounced", minutes: 2, waitFor: "comments" })).toEqual({
      type: NODE_TRIGGER_TYPE.DEBOUNCED,
      waitForApproval: false,
      waitFor: WAIT_FOR.COMMENTS,
      minutes: 2,
    });
  });

  it("accepts the camelCase waitForApproval spelling", () => {
    expect(parseNodeTrigger({ type: "manual", waitForApproval: true })).toEqual({
      type: NODE_TRIGGER_TYPE.MANUAL,
      waitForApproval: true,
    });
  });

  it("prefers snake_case when both spellings are present", () => {
    expect(parseNodeTrigger({ type: "debounced", wait_for: "timer", waitFor: "comments" })).toMatchObject({
      waitFor: WAIT_FOR.TIMER,
    });
  });
});

describe("parseNodeTrigger — rejections", () => {
  it("rejects non-object input", () => {
    for (const bad of [null, undefined, "auto", 42, [], true]) {
      expect(() => parseNodeTrigger(bad)).toThrow(NodeTriggerError);
      expect(() => parseNodeTrigger(bad)).toThrow(/must be a mapping/);
    }
  });

  it("rejects the removed legacy approval start type (migrated to auto + the gate)", () => {
    expect(() => parseNodeTrigger({ type: "approval" })).toThrow(NodeTriggerError);
    expect(() => parseNodeTrigger({ type: "approval" })).toThrow(/unknown node trigger type "approval"/);
  });

  it("rejects unknown trigger types", () => {
    expect(() => parseNodeTrigger({ type: "webhook" })).toThrow(NodeTriggerError);
    expect(() => parseNodeTrigger({ type: "webhook" })).toThrow(/unknown node trigger type "webhook"/);
  });

  it("rejects wrong-typed and negative minutes", () => {
    expect(() => parseNodeTrigger({ type: "debounced", minutes: "5" })).toThrow(NodeTriggerError);
    expect(() => parseNodeTrigger({ type: "debounced", minutes: -1 })).toThrow(/non-negative/);
    expect(() => parseNodeTrigger({ type: "debounced", minutes: Number.NaN })).toThrow(/non-negative/);
  });

  it("rejects wait_for sources outside WAIT_FOR_SOURCES (both spellings)", () => {
    expect(() => parseNodeTrigger({ type: "auto", wait_for: "gitlab_pipeline" })).toThrow(/unknown wait_for source/);
    expect(() => parseNodeTrigger({ type: "auto", waitFor: 123 })).toThrow(NodeTriggerError);
  });

  it("rejects a non-boolean wait_for_approval (both spellings)", () => {
    expect(() => parseNodeTrigger({ type: "auto", wait_for_approval: "yes" })).toThrow(/must be a boolean/);
    expect(() => parseNodeTrigger({ type: "auto", waitForApproval: "yes" })).toThrow(/must be a boolean/);
  });

  it("rejects debounced + approval with a clear message (both spellings)", () => {
    expect(() => parseNodeTrigger({ type: "debounced", wait_for_approval: true })).toThrow(NodeTriggerError);
    expect(() => parseNodeTrigger({ type: "debounced", wait_for_approval: true })).toThrow(
      /debounced node cannot hold for approval/,
    );
    expect(() => parseNodeTrigger({ type: "debounced", waitForApproval: true })).toThrow(
      /debounced node cannot hold for approval/,
    );
  });
});
