import { describe, expect, it } from 'vitest';
import { stepDurationLabel } from './nodeDuration';

describe('stepDurationLabel', () => {
  it('formats the completed leg from the backend timing stamps', () => {
    expect(
      stepDurationLabel({ startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:30.000Z' })
    ).toBe('1m 30s');
  });

  it('is empty while the node is still running (no finishedAt yet)', () => {
    expect(stepDurationLabel({ startedAt: '2026-01-01T00:00:00.000Z', finishedAt: null })).toBe('');
  });

  it('is empty for legacy rows with no stamps at all', () => {
    expect(stepDurationLabel({ startedAt: null, finishedAt: null })).toBe('');
  });

  it('is empty for unparseable or inverted stamps — never a wrong number', () => {
    expect(stepDurationLabel({ startedAt: 'not-a-date', finishedAt: '2026-01-01T00:00:05.000Z' })).toBe('');
    expect(stepDurationLabel({ startedAt: '2026-01-01T00:00:05.000Z', finishedAt: '2026-01-01T00:00:00.000Z' })).toBe('');
  });
});
