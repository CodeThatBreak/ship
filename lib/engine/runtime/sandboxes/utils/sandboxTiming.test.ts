import { describe, expect, it } from 'vitest';
import { timingFields } from './sandboxTiming';

describe('timingFields', () => {
  it('derives the EventTiming contract from the phase start and end', () => {
    const out = timingFields('2026-01-01T00:00:00.000Z', new Date('2026-01-01T00:00:12.500Z'));
    expect(out).toEqual({
      startedAt: '2026-01-01T00:00:00.000Z',
      finishedAt: '2026-01-01T00:00:12.500Z',
      durationMs: 12500,
    });
  });

  it('returns a null startedAt + null durationMs when the row has no start stamp (legacy row)', () => {
    const out = timingFields(null, new Date('2026-01-01T00:00:12.000Z'));
    expect(out).toEqual({ startedAt: null, finishedAt: '2026-01-01T00:00:12.000Z', durationMs: null });
  });

  it('returns a null durationMs for an unparseable start stamp — unknown, never zero', () => {
    const out = timingFields('not-a-date', new Date('2026-01-01T00:00:12.000Z'));
    expect(out.startedAt).toBe('not-a-date');
    expect(out.durationMs).toBeNull();
  });
});
