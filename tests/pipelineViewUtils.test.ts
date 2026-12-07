import { describe, expect, it } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import type { FlowData, Node } from '@/types/flow';
import { PIPELINE_VIEW_PHASE } from '@/components/flows/panels/views/components/pipelineView/constants/pipelineViewPhases';
import { canRetriggerPipeline } from '@/components/flows/panels/views/components/pipelineView/utils/canRetriggerPipeline';
import { getCurrentPipelineOutput } from '@/components/flows/panels/views/components/pipelineView/utils/currentPipelineOutput';
import { hasFlowMr } from '@/components/flows/panels/views/components/pipelineView/utils/flowMr';
import { getPipelineGuidance } from '@/components/flows/panels/views/components/pipelineView/utils/pipelineGuidance';
import { getPipelineRunConsequences } from '@/components/flows/panels/views/components/pipelineView/utils/pipelineConsequences';
import { validatePipelineInput } from '@/components/flows/panels/views/components/pipelineView/utils/pipelineInputValues';
import { parsePipelineOutput } from '@/components/flows/panels/views/components/pipelineView/utils/pipelineOutputSchema';
import {
  getPipelineBranchRequirement,
  getPipelineTargetBranch,
  requiresBranchSelection,
} from '@/components/flows/panels/views/components/pipelineView/utils/pipelineTarget';
import { getPipelineViewPhase } from '@/components/flows/panels/views/components/pipelineView/utils/pipelineViewPhase';
import { PIPELINE_BRANCH_REQUIREMENT } from '@/components/flows/panels/views/components/pipelineView/constants/pipelineBranchRequirement';

const output = {
  pipelineId: 7,
  status: 'failed',
  fixes: 2,
  branchName: 'feature/external',
  timedOut: true,
  watchOnly: true,
  mrState: 'merged',
};

const node: Node = {
  id: 'node-pipeline',
  nodeKey: 'ci',
  type: 'pipeline',
  status: FLOW_STATUS.PENDING,
  input: { branchName: ' feature/input ' },
  output,
  artifacts: [],
};

const flow: FlowData = {
  id: 'flow-pipeline',
  name: 'Pipeline',
  status: FLOW_STATUS.ACTIVE,
  branches: [],
  task: {
    key: 'DEV-1',
    summary: 'Pipeline',
    status: 'open',
    issueType: 'task',
    priority: 'medium',
    externalUrl: '',
  },
  nodes: [node],
};

const config = {
  max_fix_attempts: 3,
  poll_interval_sec: 20,
  play_manual_jobs: true,
  auto_trigger_pipeline: true,
  gate_timeout_min: 80,
};

describe('pipeline view model', () => {
  it('parses the complete current output contract and rejects malformed output', () => {
    expect(parsePipelineOutput(output)).toEqual(output);
    expect(parsePipelineOutput(null)).toBeNull();
    expect(() => parsePipelineOutput({ status: 'failed' })).toThrow();
    expect(() => parsePipelineOutput({ ...output, fixes: -1 })).toThrow();
  });

  it('separates last output from the current episode', () => {
    const green = { pipelineId: 7, status: 'success', fixes: 0 };
    expect(getCurrentPipelineOutput(FLOW_STATUS.PENDING, green)).toBeNull();
    expect(getCurrentPipelineOutput(FLOW_STATUS.RUNNING, green)).toBeNull();
    expect(getCurrentPipelineOutput(FLOW_STATUS.FAILED, green)).toBeNull();
    expect(getCurrentPipelineOutput(FLOW_STATUS.FAILED, output)).toEqual(output);
    expect(getCurrentPipelineOutput(FLOW_STATUS.AWAITING_APPROVAL, green)).toEqual(green);
    expect(getCurrentPipelineOutput(FLOW_STATUS.APPROVED, green)).toEqual(green);
  });

  it('derives explicit phases for every node status', () => {
    expect(getPipelineViewPhase(FLOW_STATUS.PENDING, null)).toBe(PIPELINE_VIEW_PHASE.READY);
    expect(getPipelineViewPhase(FLOW_STATUS.RUNNING, output)).toBe(PIPELINE_VIEW_PHASE.RUNNING);
    expect(getPipelineViewPhase(FLOW_STATUS.WAITING, output)).toBe(PIPELINE_VIEW_PHASE.WAITING);
    expect(getPipelineViewPhase(FLOW_STATUS.AWAITING_APPROVAL, output)).toBe(PIPELINE_VIEW_PHASE.AWAITING_APPROVAL);
    expect(getPipelineViewPhase(FLOW_STATUS.APPROVED, output)).toBe(PIPELINE_VIEW_PHASE.APPROVED);
    expect(getPipelineViewPhase(FLOW_STATUS.SKIPPED, output)).toBe(PIPELINE_VIEW_PHASE.SKIPPED);
    expect(getPipelineViewPhase(FLOW_STATUS.FAILED, output)).toBe(PIPELINE_VIEW_PHASE.FAILED);
    expect(getPipelineViewPhase(FLOW_STATUS.DONE, { ...output, status: 'success' })).toBe(
      PIPELINE_VIEW_PHASE.SUCCEEDED
    );
    expect(getPipelineViewPhase(FLOW_STATUS.DONE, output)).toBe(PIPELINE_VIEW_PHASE.COMPLETED);
    expect(getPipelineViewPhase(FLOW_STATUS.DONE, null)).toBe(PIPELINE_VIEW_PHASE.COMPLETED);
  });

  it('offers retrigger only for a failed pipeline on a failed gate', () => {
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, output)).toBe(true);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, { ...output, status: 'canceled' })).toBe(false);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.FAILED, { ...output, pipelineId: null })).toBe(false);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.SUCCEEDED, output)).toBe(false);
    expect(canRetriggerPipeline(PIPELINE_VIEW_PHASE.APPROVED, output)).toBe(false);
  });

  it('preserves the input target before the last output target', () => {
    expect(getPipelineTargetBranch(node, parsePipelineOutput(output))).toBe('feature/input');
    expect(getPipelineTargetBranch({ ...node, input: null }, parsePipelineOutput(output))).toBe('feature/external');
    expect(getPipelineTargetBranch({ ...node, input: null }, null)).toBe('');
  });

  it('requires a branch for zero known MRs, permits one, and rejects ambiguous fallback', () => {
    const one = { id: '1', flowId: flow.id, name: 'one', status: 'done', mrIid: 2, order: 0 };
    const two = { id: '2', flowId: flow.id, name: 'two', status: 'done', mrIid: 3, order: 1 };
    expect(getPipelineBranchRequirement(flow, '')).toBe(PIPELINE_BRANCH_REQUIREMENT.REQUIRED);
    expect(requiresBranchSelection(flow, '')).toBe(true);
    expect(getPipelineBranchRequirement({ ...flow, branches: [one] }, '')).toBe(PIPELINE_BRANCH_REQUIREMENT.OPTIONAL);
    expect(requiresBranchSelection({ ...flow, branches: [one] }, '')).toBe(false);
    expect(getPipelineBranchRequirement({ ...flow, branches: [one, two] }, '')).toBe(
      PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS
    );
    expect(requiresBranchSelection({ ...flow, branches: [one, two] }, '')).toBe(true);
    expect(requiresBranchSelection({ ...flow, branches: [one, two] }, 'two')).toBe(false);
    expect(requiresBranchSelection({ ...flow, mrIid: 1, branches: [one, two] }, '')).toBe(false);
  });

  it('recognizes only usable MR iids as resolvable defaults', () => {
    expect(hasFlowMr({ ...flow, mrIid: 1, mrUrl: undefined })).toBe(true);
    expect(hasFlowMr({ ...flow, mrIid: undefined, mrUrl: undefined })).toBe(false);
    expect(hasFlowMr({ ...flow, mrIid: undefined, mrUrl: 'https://example.com/mr/1', mrBranch: 'main' })).toBe(false);
    expect(
      hasFlowMr({
        ...flow,
        branches: [
          { id: '1', flowId: flow.id, name: 'one', status: 'done', mrUrl: 'https://example.com/mr/2', order: 0 },
        ],
      })
    ).toBe(false);
    expect(
      hasFlowMr({
        ...flow,
        branches: [{ id: '1', flowId: flow.id, name: 'one', status: 'done', mrIid: 2, order: 0 }],
      })
    ).toBe(true);
  });

  it('validates blank input against the actual fallback semantics', () => {
    expect(validatePipelineInput({ branch: ' ', message: '' }, PIPELINE_BRANCH_REQUIREMENT.REQUIRED)).toEqual({
      ok: false,
      error: {
        field: 'branch',
        message: 'Enter a branch with an open MR because no default merge request is available.',
      },
    });
    expect(validatePipelineInput({ branch: ' ', message: '' }, PIPELINE_BRANCH_REQUIREMENT.AMBIGUOUS).ok).toBe(false);
    expect(validatePipelineInput({ branch: ' ', message: '' }, PIPELINE_BRANCH_REQUIREMENT.OPTIONAL).ok).toBe(true);
    expect(
      validatePipelineInput({ branch: 'feature/explicit', message: '' }, PIPELINE_BRANCH_REQUIREMENT.REQUIRED).ok
    ).toBe(true);
  });

  it('describes config-derived consequences, including Watch Mode', () => {
    expect(getPipelineRunConsequences(config)).toEqual([
      'May create and start a pipeline when the merge request has none.',
      'May play manual CI jobs.',
      'Up to 3 fix agents may push commits to the target branch.',
    ]);
    expect(
      getPipelineRunConsequences({
        ...config,
        max_fix_attempts: 0,
        auto_trigger_pipeline: false,
        play_manual_jobs: false,
      })
    ).toEqual([
      'Uses an existing pipeline; a missing pipeline is not started.',
      'Leaves manual CI jobs untouched.',
      'Watch Mode records the CI result and continues; no fix agents will push commits.',
    ]);
  });

  it('explains timeout, MR release, watch mode, and green results', () => {
    expect(getPipelineGuidance({ done: true, hasMr: true, output: parsePipelineOutput(output) })).toBe(
      'Pipeline #7 failed — the MR merged, so the gate continued.'
    );
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: 7, status: 'running', fixes: 0, watchOnly: true, timedOut: true },
      })
    ).toBe('Pipeline #7 did not finish before the timeout — Watch Mode recorded the status and continued.');
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: 7, status: 'success', fixes: 2 },
      })
    ).toBe('Re-run after new commits, or run the gate on another branch with an open MR.');
  });

  it('states the absence instead of a Pipeline #— placeholder when no pipeline was observed', () => {
    // G4 release: the MR merged/closed before the gate observed any pipeline
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: null, status: 'unknown', fixes: 0, mrState: 'merged' },
      })
    ).toBe('The MR merged before any pipeline was observed — the gate continued without a CI result.');
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: null, status: 'unknown', fixes: 0, mrState: 'closed' },
      })
    ).toBe('The MR closed before any pipeline was observed — the gate continued without a CI result.');
    // watch-mode deadline with no seen pipeline
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: null, status: 'unknown', fixes: 0, watchOnly: true, timedOut: true },
      })
    ).toBe('No pipeline was observed before the timeout — Watch Mode recorded the gate and continued.');
    expect(
      getPipelineGuidance({
        done: true,
        hasMr: true,
        output: { pipelineId: null, status: 'unknown', fixes: 0, watchOnly: true },
      })
    ).toBe('No pipeline was observed — Watch Mode continued without a CI result.');
  });
});
