import 'server-only';

import type { SandboxRow } from '../../../db/rows';
import { NotFoundError } from '../../../errors';
import { SANDBOX_STATUS } from '../../runtime/sandboxes/constants/sandboxVocabulary';
import type { SandboxManager } from '../../runtime/sandboxes/sandboxManager';
import type { AgentToolAuth } from '../types/tools';

/**
 * The sandbox tools' shared resolution rule: the authenticated attempt's OWN
 * node's live sandbox row, or a loud 404. `AgentToolService.authenticate`
 * already proved the caller's attempt owns THIS node — resolving only ever by
 * `auth.nodeId` (never a client-supplied id) is what keeps that proof intact:
 * an agent can only ever reach its own node's sandbox, never another node's
 * and never another flow's.
 */
export const sandboxForNode = async (manager: SandboxManager, auth: AgentToolAuth): Promise<SandboxRow> => {
  const sandbox = await manager.sandboxForNode(auth.nodeId);
  if (!sandbox || sandbox.status !== SANDBOX_STATUS.RUNNING) {
    throw new NotFoundError('sandbox', auth.nodeKey);
  }
  return sandbox;
};
