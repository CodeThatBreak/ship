/** The build run-input modal's pure form logic: prefill, validation, payload. */
import { describe, expect, it } from 'vitest';
import { FLOW_STATUS } from '@/constants/flow';
import type { Node } from '@/types/flow';
import {
  BUILD_INPUT_FIELD_KEY,
  BUILD_PLAN_REQUIRED_MESSAGE,
} from '@/components/flows/panels/views/components/build/constants/buildInputFields';
import {
  buildRunPayload,
  initialBuildInputValues,
  validateBuildInput,
} from '@/components/flows/panels/views/components/build/utils/buildInputFormValues';

const node: Node = {
  id: 'node-1',
  nodeKey: 'build',
  type: 'build',
  status: FLOW_STATUS.PENDING,
  input: { plan: 'Ship the login page', branchName: 'external-branch' },
  artifacts: [],
};

const blank = { plan: '', branch: '' };

describe('build input form', () => {
  it("prefills from the node's recorded input, string-backed", () => {
    expect(initialBuildInputValues(node)).toEqual({
      plan: 'Ship the login page',
      branch: 'external-branch',
    });
    expect(initialBuildInputValues({ ...node, input: null })).toEqual(blank);
    expect(initialBuildInputValues({ ...node, input: { plan: 7 } })).toEqual(blank);
  });

  it('fails a trim-empty plan on the plan field and passes any non-empty one', () => {
    expect(validateBuildInput(blank)).toEqual({
      ok: false,
      error: {
        field: BUILD_INPUT_FIELD_KEY.PLAN,
        message: BUILD_PLAN_REQUIRED_MESSAGE,
      },
    });
    expect(validateBuildInput({ plan: '   ', branch: '' }).ok).toBe(false);
    expect(validateBuildInput({ plan: 'Build the widget', branch: '' }).ok).toBe(true);
  });

  it('builds the run_node payload: trimmed plan, optional branchName', () => {
    expect(buildRunPayload('build', { plan: '  Ship it  ', branch: ' external-branch ' })).toEqual({
      nodeKey: 'build',
      input: { plan: 'Ship it', branchName: 'external-branch' },
    });
    expect(buildRunPayload('build', { plan: 'Ship it', branch: '  ' })).toEqual({
      nodeKey: 'build',
      input: { plan: 'Ship it', branchName: undefined },
    });
  });
});
