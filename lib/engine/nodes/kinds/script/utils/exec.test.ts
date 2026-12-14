import { describe, expect, it } from 'vitest';

import { SCRIPT_LOG_TAIL_LINE_MAX_CHARS, SCRIPT_PROCESS_MAX_BUFFER_BYTES } from '../constants/scriptLimits';
import { ScriptOutputTooLargeError } from '../../../../errors/scriptOutputTooLargeError';
import { headLines, runProcess, tailLines } from './exec';

describe('runProcess — output caps (T28)', () => {
  it('a missing binary rejects with a launch failure', async () => {
    await expect(
      runProcess('devflow-definitely-missing-binary-t28', [], {
        input: '{}',
        timeoutMs: 5_000,
        cwd: process.cwd(),
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      })
    ).rejects.toThrow(/failed to launch/);
  });

  it('stdout past the maxBuffer cap fails typed instead of buffering unbounded', async () => {
    await expect(
      runProcess('node', ['-e', `process.stdout.write('x'.repeat(${SCRIPT_PROCESS_MAX_BUFFER_BYTES + 100_000}))`], {
        input: '{}',
        timeoutMs: 10_000,
        cwd: process.cwd(),
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      })
    ).rejects.toThrow(ScriptOutputTooLargeError);
  });
});

describe('log line caps (T28)', () => {
  it('tailLines caps each line and keeps only the last N lines', () => {
    const longLine = 'y'.repeat(SCRIPT_LOG_TAIL_LINE_MAX_CHARS + 500);
    const text = Array.from({ length: 30 }, (_, i) => (i === 29 ? longLine : `line-${i}`)).join('\n');
    const tail = tailLines(text).split('\n');
    expect(tail).toHaveLength(20);
    expect(tail[0]).toBe('line-10');
    expect(tail[19]).toContain('(truncated)');
    expect(tail[19].length).toBeLessThanOrEqual(SCRIPT_LOG_TAIL_LINE_MAX_CHARS + 20);
  });

  it('headLines caps each diagnostic line too', () => {
    const longLine = 'z'.repeat(SCRIPT_LOG_TAIL_LINE_MAX_CHARS + 500);
    expect(headLines(longLine)).toContain('(truncated)');
    expect(headLines(longLine).length).toBeLessThanOrEqual(SCRIPT_LOG_TAIL_LINE_MAX_CHARS + 20);
  });
});
