/** The verify node's config derivations: mode, fix budget, health budget and
 *  the author's declared commands — read from the node snapshot's `config`. */
import type { Node } from '@/types/flow';
import { SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT } from '../constants/sandbox';
import {
  DEFAULT_HEALTH_PATH,
  DEFAULT_RUN_COMMAND,
  MAX_FIX_ATTEMPTS_CAP,
  VERIFY_MODE,
  type VerifyMode,
} from '../constants/verify';
import type { VerifyConfigFacts } from '../types/verifyConfig';
import { configRecordOf, numberOrNull, stringOf } from './eventValues';

export const verifyModeOf = (node: Node): VerifyMode => {
  const raw = configRecordOf(node).verify_mode;
  if (raw === VERIFY_MODE.AGENT) return VERIFY_MODE.AGENT;
  return VERIFY_MODE.COMMAND;
};

/** The bounded fix budget (VerifyDefSchema: 0–5, default 0 = watch mode). */
export const maxFixAttemptsOf = (node: Node): number => {
  const raw = configRecordOf(node).max_fix_attempts;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) return 0;
  return Math.min(raw, MAX_FIX_ATTEMPTS_CAP);
};

/** The health budget the engine enforces (the schema default when the config
 *  snapshot omits the key) — the bring-up's dominant clock. */
export const healthTimeoutMsOf = (node: Node): number => {
  const raw = numberOrNull(configRecordOf(node).health_timeout_ms);
  if (raw == null) return SANDBOX_HEALTH_TIMEOUT_MS_DEFAULT;
  return raw;
};

export const configFactsOf = (node: Node): VerifyConfigFacts => {
  const cfg = configRecordOf(node);
  const runCommand = stringOf(cfg.run_command);
  const healthPath = stringOf(cfg.health_path);
  return {
    installCommand: stringOf(cfg.install_command),
    runCommand: runCommand ?? DEFAULT_RUN_COMMAND,
    verifyCommand: stringOf(cfg.verify_command),
    verifyModel: stringOf(cfg.verify_model),
    healthPath: healthPath ?? DEFAULT_HEALTH_PATH,
    healthTimeoutMs: numberOrNull(cfg.health_timeout_ms),
  };
};
