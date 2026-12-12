import { describe, expect, it } from 'vitest';
import { eventTimingSuffix } from './eventTimingSuffix';
import type { FeedEvent } from '../timeline';

const ev = (data: Record<string, unknown> | null): FeedEvent => ({
  id: 'evt_1',
  flowId: 'flow-1',
  nodeId: 'node-1',
  type: 'lifecycle',
  message: 'sandbox ready at http://127.0.0.1:32123',
  data,
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('eventTimingSuffix', () => {
  it('appends the formatted duration for an event carrying the EventTiming contract', () => {
    expect(eventTimingSuffix(ev({ startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:12.000Z', durationMs: 12000 }))).toBe(' · 12s');
  });

  it('is empty when the event carries no timing data', () => {
    expect(eventTimingSuffix(ev(null))).toBe('');
    expect(eventTimingSuffix(ev({ baseUrl: 'http://127.0.0.1:32123' }))).toBe('');
  });

  it('is empty for a null or non-numeric durationMs — never a fabricated "0s"', () => {
    expect(eventTimingSuffix(ev({ durationMs: null }))).toBe('');
    expect(eventTimingSuffix(ev({ durationMs: '12000' }))).toBe('');
  });
});
