import { describe, expect, it } from 'vitest';

import { parseDiff } from './parseDiff';

const SAMPLE = [
  'diff --git a/src/a.ts b/src/a.ts',
  'index 111..222 100644',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1,2 +1,2 @@',
  '-old line',
  '+new line',
  '+another new line',
  'diff --git a/src/b.ts b/src/b.ts',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1,1 +0,0 @@',
  '-removed only',
  '',
].join('\n');

describe('parseDiff', () => {
  it('splits per-file chunks with destination paths and content +/- counts', () => {
    const files = parseDiff(SAMPLE);
    expect(files).toHaveLength(2);
    expect(files[0]).toMatchObject({ file: 'src/a.ts', additions: 2, deletions: 1 });
    expect(files[0]?.patch.startsWith('diff --git a/src/a.ts b/src/a.ts')).toBe(true);
    expect(files[1]).toMatchObject({ file: 'src/b.ts', additions: 0, deletions: 1 });
  });

  it('ignores +++/--- headers and returns [] for empty input', () => {
    expect(parseDiff('')).toEqual([]);
    const [only] = parseDiff(SAMPLE);
    expect(only?.additions).toBe(2);
    expect(only?.deletions).toBe(1);
  });
});
