import 'server-only';

import fs from 'fs';
import path from 'path';
import type { DepPolicy } from '../types/depPolicyTypes';

/**
 * Base class for an ecosystem rule in the strategy table: each rule decides
 * whether it applies to a repo tree and produces the DepPolicy when it does.
 * Subclass + add to `DepPolicyResolver.rules` — no node logic changes.
 */
export abstract class EcosystemRule {
  abstract readonly name: string;
  /** Does this rule recognize the repo tree? */
  abstract applies(hubPath: string): boolean;
  /** The policy for a recognized repo. */
  abstract policy(hubPath: string): DepPolicy;
  protected exists(hubPath: string, file: string): boolean {
    return fs.existsSync(path.join(hubPath, file));
  }
}
