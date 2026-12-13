import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { DepStrategy } from '../../depPolicy/constants/depStrategy';
import type { DepPolicy } from '../../depPolicy/types/index';
import type { SetupStepEvent, SetupStepKey } from './types/index';
import { WorktreeSetup } from './worktreeSetup';

/**
 * The executor's structured step lifecycle (the `onStep` callback): one
 * started/finished pair per pipeline step, in execution order, carrying the
 * step's stable machine key and the measured duration. The engine maps these
 * onto the coded `worktree.deps_step_*` feed events; the pure layer only
 * reports.
 */
describe('WorktreeSetup step lifecycle (onStep)', () => {
  it('emits a started/finished pair per step, in order, with durations', async () => {
    const hub = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wthub-')));
    const wt = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wtwt-')));
    const events: SetupStepEvent[] = [];

    // a no-op strategy keeps the run cheap — the pipeline still walks its
    // real step sequence (no setup_command → four steps)
    const policy: DepPolicy = { strategy: DepStrategy.None, source: 'test' };
    const result = await new WorktreeSetup().run({
      hubPath: hub,
      worktreePath: wt,
      policy,
      onEvent: () => undefined,
      onStep: event => events.push(event),
    });

    expect(result.ok, `setup failed: ${result.error}`).toBe(true);
    expect(events.filter(e => e.kind === 'started').map(e => e.step)).toEqual<SetupStepKey[]>([
      'shared_dirs',
      'config_sync',
      'cache_copy',
      'install',
    ]);
    const finished = events.filter((e): e is Extract<SetupStepEvent, { kind: 'finished' }> => e.kind === 'finished');
    expect(finished.map(e => e.step)).toEqual(['shared_dirs', 'config_sync', 'cache_copy', 'install']);
    for (const e of finished) {
      expect(e.durationMs).toBeGreaterThanOrEqual(0);
    }
    // every started has a finished sibling (no step left open on success)
    expect(events.filter(e => e.kind === 'started')).toHaveLength(finished.length);
  });
});
