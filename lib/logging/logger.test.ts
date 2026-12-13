import { describe, expect, it } from 'vitest';

// keep the suite's output clean: the real logger writes to stdout
process.env.LOG_LEVEL = 'silent';

const { logger, moduleLogger } = await import('./logger');

describe('moduleLogger', () => {
  it('binds the module name for structured output', () => {
    expect(moduleLogger('bg-runner').bindings()).toEqual({ module: 'bg-runner' });
  });

  it('names distinct children independently', () => {
    expect(moduleLogger('worktrees').bindings()).toEqual({ module: 'worktrees' });
  });

  it('logs at every level without throwing (stdout is the sink)', () => {
    expect(() => {
      logger.debug('unit test debug');
      moduleLogger('test').info({ flowId: 'flow-1' }, 'unit test info');
      moduleLogger('test').warn('unit test warn');
      logger.error({ err: new Error('unit test error') }, 'unit test error');
    }).not.toThrow();
  });
});
