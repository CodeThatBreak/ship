/**
 * Pipeline preview presence: `previewPrompt` is a second call site for the
 * task vocabulary (the run path is gated in `gateFixRunner.test.ts`). The
 * popover offers `template.variables`; a preview body referencing every
 * `task.*` name must resolve every one — `PromptVars` keys are optional, so
 * `tsc` cannot catch a forgotten spread here.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { assignTestDatabase, resetTestDatabase } from '../../../../../tests/helpers/testDatabase';

assignTestDatabase();

beforeAll(resetTestDatabase);

await import('../../registry');
const { PipelineNode } = await import('./pipelineNode');
const { TASK_PROMPT_VAR_NAMES } = await import('../../../prompts/vars/promptVars');
import type { FlowCtx } from '../../shared/runContext/types/flowContext';
import type { FlowContextHelper } from '../../shared/runContext/flowContextHelper';
import type { NodeSupport } from '../../shared/nodeSupport';
import type { AgentRunner } from '../../../harness/harnessExports';
import type { GitHostResolver } from '../../../ports/gitHost';
import type { NodeRow } from '../../../../db/rows';

const TASK_VARS = {
  'task.context': 'T-PIPE context',
  'task.key': 'T-PIPE',
  'task.summary': 'pipeline preview test',
  'task.type': 'story',
  'task.description': 'pipeline preview task description',
  'task.status': 'open',
  'task.priority': 'P2',
  'task.issue_type': 'story',
  'task.canonical_status': 'todo',
  'task.canonical_priority': 'medium',
  'task.canonical_issue_type': 'story',
  'task.repo_url': 'https://git.example.com/repo.git',
};

const ctx = {
  flow: { id: 'flw_pipe_pv', mrBranch: 'feature/x', executionMode: 'cloud' },
  task: { id: 'task_pipe_pv', type: 'generic', key: 'T-PIPE', summary: 'pipeline preview test', fields: {} },
  repo: { defaultBranch: 'main' },
} as unknown as FlowCtx;

const ctxHelper = {
  taskPromptVars: () => TASK_VARS,
  execMode: () => 'cloud',
  buildBranch: () => 'feature/x',
} as unknown as FlowContextHelper;

describe('PipelineNode previewPrompt — the full task vocabulary', () => {
  it('resolves every task var in a preview body', async () => {
    const node = new PipelineNode({} as NodeSupport, {} as AgentRunner, ctxHelper, {} as GitHostResolver);
    const body = TASK_PROMPT_VAR_NAMES.map(name => `${name}={{${name}}};`).join('\n');
    const row = {
      id: 'node_pipe_pv',
      flowId: 'flw_pipe_pv',
      nodeKey: 'pipeline',
      type: 'pipeline',
      status: 'pending',
      config: { fix_prompt_body: body },
    } as unknown as NodeRow;

    const preview = await node.previewPrompt(ctx, row, {});
    if (!preview) throw new Error('expected a pipeline preview');

    for (const name of TASK_PROMPT_VAR_NAMES) {
      expect(preview.assembly.final, name).not.toContain(`{{${name}}}`);
      expect(preview.assembly.final, name).not.toContain(`${name}=;`);
    }
  });
});
