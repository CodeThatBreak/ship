import { describe, expect, it } from "vitest";

import { buildStartViewActions } from "@/components/flows/panels/views/components/startView/utils/getStartActions";
import { getStartViewPhase } from "@/components/flows/panels/views/components/startView/utils/startViewPhase";
import {
  START_VIEW_CTA_ACTION,
} from "@/components/flows/panels/views/components/startView/constants/startViewCta";
import {
  START_VIEW_PHASE,
} from "@/components/flows/panels/views/components/startView/constants/startViewPhases";
import { FLOW_STATUS, NODE_TRIGGER_TYPE } from "@/constants/flow";

describe("getStartViewPhase — the Start node's phase from status", () => {
  it("a pending manual start awaits the user's click; a pending auto start does not", () => {
    expect(getStartViewPhase(FLOW_STATUS.PENDING, false, NODE_TRIGGER_TYPE.MANUAL)).toBe(
      START_VIEW_PHASE.AWAITING,
    );
    expect(getStartViewPhase(FLOW_STATUS.PENDING, false, NODE_TRIGGER_TYPE.AUTO)).toBe(
      START_VIEW_PHASE.INACTIVE,
    );
    // pending labels depend only on Manual vs Auto — the gate does not change
    // the pending state (the gated auto start runs on its own, then holds)
    expect(
      getStartViewPhase(FLOW_STATUS.PENDING, false, `${NODE_TRIGGER_TYPE.AUTO}`),
    ).toBe(START_VIEW_PHASE.INACTIVE);
  });

  it("awaiting_approval is its own phase — the Start ran and holds its published values", () => {
    expect(
      getStartViewPhase(FLOW_STATUS.AWAITING_APPROVAL, true, NODE_TRIGGER_TYPE.MANUAL),
    ).toBe(START_VIEW_PHASE.AWAITING_APPROVAL);
    expect(
      getStartViewPhase(FLOW_STATUS.AWAITING_APPROVAL, false, NODE_TRIGGER_TYPE.AUTO),
    ).toBe(START_VIEW_PHASE.AWAITING_APPROVAL);
  });

  it.each([
    [FLOW_STATUS.RUNNING, START_VIEW_PHASE.INACTIVE],
    [FLOW_STATUS.WAITING, START_VIEW_PHASE.INACTIVE],
  ])("%s stays inactive — the shell renders the running/wait state", (status, phase) => {
    expect(getStartViewPhase(status, false, NODE_TRIGGER_TYPE.AUTO)).toBe(phase);
  });

  it("failed and terminal statuses map to their phases", () => {
    expect(getStartViewPhase(FLOW_STATUS.FAILED, false, NODE_TRIGGER_TYPE.AUTO)).toBe(
      START_VIEW_PHASE.FAILED,
    );
    expect(getStartViewPhase(FLOW_STATUS.DONE, true, NODE_TRIGGER_TYPE.AUTO)).toBe(
      START_VIEW_PHASE.PUBLISHED,
    );
    expect(getStartViewPhase(FLOW_STATUS.DONE, false, NODE_TRIGGER_TYPE.AUTO)).toBe(
      START_VIEW_PHASE.COMPLETED,
    );
  });
});

describe("buildStartViewActions — CTA per phase", () => {
  it("the awaiting-approval phase offers only the generic Approve", () => {
    const actions = buildStartViewActions({
      phase: START_VIEW_PHASE.AWAITING_APPROVAL,
      actionPending: false,
      needsInput: false,
      missingRequiredCount: 0,
      hasFields: true,
    });

    expect(actions.map((a) => a.id)).toEqual([START_VIEW_CTA_ACTION.APPROVE]);
    expect(actions[0]?.label).toBe("Approve");
  });

  it("pending and failed phases keep their start/edit actions", () => {
    expect(
      buildStartViewActions({
        phase: START_VIEW_PHASE.AWAITING,
        actionPending: false,
        needsInput: false,
        missingRequiredCount: 0,
        hasFields: true,
      }).map((a) => a.id),
    ).toEqual([START_VIEW_CTA_ACTION.START, START_VIEW_CTA_ACTION.EDIT_VALUES]);
    expect(
      buildStartViewActions({
        phase: START_VIEW_PHASE.FAILED,
        actionPending: false,
        needsInput: false,
        missingRequiredCount: 0,
        hasFields: false,
      }).map((a) => a.id),
    ).toEqual([START_VIEW_CTA_ACTION.START]);
  });

  it("inactive and terminal phases offer no start actions", () => {
    for (const phase of [
      START_VIEW_PHASE.INACTIVE,
      START_VIEW_PHASE.PUBLISHED,
      START_VIEW_PHASE.COMPLETED,
    ]) {
      expect(
        buildStartViewActions({
          phase,
          actionPending: false,
          needsInput: false,
          missingRequiredCount: 0,
          hasFields: true,
        }),
      ).toEqual([]);
    }
  });
});
