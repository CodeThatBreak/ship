import { vi } from 'vitest';
import type { Logger } from 'pino';

/**
 * Shared spies backing the `lib/logging/logger` mock (see the `vi.mock` blocks
 * that import this helper). The mock factory and the test file resolve this
 * module to the same instance, so the same fn objects back every assertion.
 */
export const loggerSpies = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

/** Reset the shared spies between tests. */
export const resetLoggerSpies = (): void => {
  for (const spy of Object.values(loggerSpies)) spy.mockReset();
};

/** A Logger-shaped stub backed by the shared spies. */
export const makeLoggerMock = (): Logger =>
  ({ debug: loggerSpies.debug, info: loggerSpies.info, warn: loggerSpies.warn, error: loggerSpies.error }) as unknown as Logger;
