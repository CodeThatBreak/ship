import { describe, expect, it } from 'vitest';
import type { Node } from '@/types/flow';
import {
  INPUT_REQUEST_ARTIFACT_KIND,
  WAITING_STATUS_COPY,
  isWaitingForInput,
  waitingStatusCopy,
} from '@/components/flows/utils/nodeWaitState';
import { FLOW_STATUS } from '@/constants/flow';

const baseNode: Node = {
  id: 'node-1',
  nodeKey: 'agent',
  type: 'agent',
  status: FLOW_STATUS.WAITING,
  artifacts: [],
};

const nodeWithInputRequest: Node = {
  ...baseNode,
  artifacts: [{ id: 'art-1', kind: INPUT_REQUEST_ARTIFACT_KIND, version: 1, status: 'draft', createdAt: '' }],
};

describe('isWaitingForInput', () => {
  it('is true for a waiting node carrying the input_request artifact', () => {
    expect(isWaitingForInput(nodeWithInputRequest)).toBe(true);
  });

  it('is false for a waiting node without the artifact (event-source wait)', () => {
    expect(isWaitingForInput(baseNode)).toBe(false);
  });

  it('is false for a non-waiting node even with the artifact', () => {
    expect(isWaitingForInput({ ...nodeWithInputRequest, status: FLOW_STATUS.RUNNING })).toBe(false);
  });
});

describe('waitingStatusCopy', () => {
  it('renders the input-hold copy when the question artifact is present', () => {
    expect(waitingStatusCopy(nodeWithInputRequest)).toBe(WAITING_STATUS_COPY.FOR_INPUT);
  });

  it('renders the wait_for source when the node waits on an event source', () => {
    expect(waitingStatusCopy({ ...baseNode, trigger: { type: 'auto', waitFor: 'webhook', waitForApproval: false } })).toBe(
      `${WAITING_STATUS_COPY.ON_SOURCE} webhook`
    );
  });

  it('falls back to the plain status when neither hold nor source applies', () => {
    expect(waitingStatusCopy(baseNode)).toBe(FLOW_STATUS.WAITING);
  });
});
