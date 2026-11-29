import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TriggerBadges } from "@/components/templateEditor/components/builder/TriggerBadges";
import { triggerHeadingLabel } from "@/components/templateEditor/constants";
import type { EditorNode } from "@/components/templateEditor/types";

const node = (overrides: Partial<EditorNode> = {}): EditorNode => ({
  key: "probe",
  nodeTemplateId: "nt_st_summarize",
  label: "Probe",
  trigger: { type: "auto" },
  joinMode: "all",
  config: {},
  inputMap: {},
  kind: null,
  icon: null,
  catalogName: "Probe",
  isBuiltin: true,
  ...overrides,
});

const badges = (node: EditorNode): string =>
  renderToStaticMarkup(createElement(TriggerBadges, { node, isDecision: false }));

describe("builder + drawer trigger badges (plan §6.4)", () => {
  it("renders start mode and approval as SEPARATE badges", () => {
    const html = badges(node({ trigger: { type: "auto", wait_for_approval: true } }));

    expect(html).toContain(">auto</span>");
    expect(html).toContain(">approval</span>");
  });

  it("shows no approval badge while the gate is off", () => {
    expect(badges(node())).not.toContain(">approval<");
  });

  it.each(["manual", "debounced"] as const)("labels the %s start mode", (type) => {
    expect(badges(node({ trigger: { type } }))).toContain(`>${type}</span>`);
  });

  it("the debounced badge carries the quiet period only as the wait marker", () => {
    expect(
      badges(node({ trigger: { type: "debounced", minutes: 5, wait_for: "comments" } })),
    ).toContain("⧗ comments");
  });
});

describe("drawer trigger heading (plan §6.4)", () => {
  it("composes the approval gate into the heading", () => {
    expect(triggerHeadingLabel({ type: "auto", wait_for_approval: true })).toBe("Auto + approval");
    expect(triggerHeadingLabel({ type: "manual", wait_for_approval: true })).toBe("Manual + approval");
  });

  it("reads the plain start-mode label when the gate is off", () => {
    expect(triggerHeadingLabel({ type: "manual" })).toBe("Manual");
    expect(triggerHeadingLabel({ type: "debounced" })).toBe("Debounced");
    expect(triggerHeadingLabel({ type: "unknown" })).toBe("unknown");
  });
});
