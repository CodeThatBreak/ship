import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('worktree wiring tripwires', () => {
  it('keeps lib/git modules free of db/engine imports', () => {
    for (const file of [
      'worktrees/worktrees.ts',
      'depPolicy/depPolicyResolver.ts',
      'depPolicy/ecosystem/ecosystemRule.ts',
      'depPolicy/ecosystem/nodeRule.ts',
      'worktrees/setup/worktreeSetup.ts',
      'worktrees/setup/step/setupStep.ts',
      'worktrees/setup/step/sharedDirs/index.ts',
      'worktrees/setup/step/configSync/index.ts',
      'worktrees/setup/step/cacheCopy/index.ts',
      'worktrees/setup/step/depPolicy/index.ts',
      'worktrees/setup/step/depPolicy/runners/depStrategyRunner.ts',
      'worktrees/setup/step/setupCommand/index.ts',
    ]) {
      const src = fs.readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(/from\s+["'].*(\.\.\/db|\.\.\/engine|@\/)/.test(src)).toBe(false);
    }
  });

  it('keeps the local runner ensure chokepoint wired', () => {
    // Follow the class file where the wiring lives, not the pin that
    // instantiates it.
    const runnerSrc = fs.readFileSync(new URL('../engine/harness/agentRunner/agentRunner.ts', import.meta.url), 'utf8');
    expect(runnerSrc.includes('this.worktrees.ensureForRun(')).toBe(true);
    const localStart = runnerSrc.indexOf("if (port.execMode === 'local') {");
    expect(localStart).toBeGreaterThan(-1);
    const localEnd = runnerSrc.indexOf('} else {', localStart);
    const localBlock = runnerSrc.slice(localStart, localEnd);
    expect(localBlock.includes('this.worktrees.ensureForRun(')).toBe(true);
  });
});
