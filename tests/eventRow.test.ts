import { describe, expect, it } from 'vitest';
import { EventRow } from '@/lib/db/rows';
import { EVENT_CODE } from '@/constants/eventCodes';

const baseEventRow = {
  id: 'ev_1',
  flowId: 'flow_1',
  nodeId: null,
  type: 'lifecycle',
  message: 'build started (agent)',
  data: { run_id: 'run_1' },
  createdAt: new Date('2026-12-13T00:00:00Z').toISOString(),
};

describe('EventRow', () => {
  it('parses a pre-migration-shaped row whose new code columns are absent', () => {
    const result = EventRow.safeParse(baseEventRow);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBeUndefined();
      expect(result.data.correlationId).toBeUndefined();
      expect(result.data.attemptId).toBeUndefined();
      expect(result.data.activityGroup).toBeUndefined();
    }
  });

  it('parses a fully-populated row with all four new values', () => {
    const result = EventRow.safeParse({
      ...baseEventRow,
      code: EVENT_CODE.AGENT_RUN_STARTED,
      correlationId: 'run_1',
      attemptId: 'attempt_1',
      activityGroup: 'worktree',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBe(EVENT_CODE.AGENT_RUN_STARTED);
      expect(result.data.correlationId).toBe('run_1');
      expect(result.data.attemptId).toBe('attempt_1');
      expect(result.data.activityGroup).toBe('worktree');
    }
  });

  it('parses a row whose new columns are explicitly null', () => {
    const result = EventRow.safeParse({
      ...baseEventRow,
      code: null,
      correlationId: null,
      attemptId: null,
      activityGroup: null,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.code).toBeNull();
      expect(result.data.correlationId).toBeNull();
      expect(result.data.attemptId).toBeNull();
      expect(result.data.activityGroup).toBeNull();
    }
  });
});
