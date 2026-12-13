import 'server-only';

import type { SandboxSpec } from '../../../runtime/sandboxes/types/sandboxTypes';
import { SANDBOX_CPUS_DEFAULT, SANDBOX_MEMORY_MB_DEFAULT } from '../../../runtime/sandboxes/constants/sandboxLimits';
import type { VerifyDef } from '../../schemas/declarativeSchemas';

/**
 * The verify sandbox spec builder (extracted from VerifyNode — the class-size
 * ceiling is shrink-only): the spec from the merged config + the flow
 * worktree, shared by the verification run and the deploy-to-inspect preview
 * so both bring the sandbox up identically. The declared env names are
 * allowlisted out of the server env (the script node's `child_env` rule;
 * `DEVFLOW_INPUT`/`DEVFLOW_OUTPUT` ride the exec call only, never the
 * container env).
 */
export const buildVerifySandboxSpec = (cfg: VerifyDef, worktreeDir: string): SandboxSpec => ({
  image: cfg.image,
  worktreeDir,
  containerPort: cfg.app_port,
  runCommand: shellArgv(cfg.run_command),
  installCommand: cfg.install_command.trim() === '' ? null : shellArgv(cfg.install_command),
  env: sandboxEnvOf(cfg),
  cpus: SANDBOX_CPUS_DEFAULT,
  memoryMb: SANDBOX_MEMORY_MB_DEFAULT,
});

/** Split an authored command string into argv (whitespace tokens — the
 *  config author owns the string, the script node's trust level; quoting
 *  magic is out of scope in v1). */
const shellArgv = (command: string): string[] =>
  command.trim().split(/\s+/).filter(Boolean);

/** Allowlisted container env: PATH + HOME always, then the declared names. */
const sandboxEnvOf = (cfg: VerifyDef): Record<string, string> => {
  const declared = (cfg.env ?? []).map(s => String(s).trim()).filter(Boolean);
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
  };
  for (const name of declared) {
    if (!(name in env)) {
      const v = process.env[name];
      if (v !== undefined) env[name] = v;
    }
  }
  return env;
};
