import { describe, expect, it } from 'vitest';
import { lintTemplate } from './templateLint';
import type { TaskUniverse } from './lintTypes';

/** The jira provider's contextFields — `task.context` is NOT one of them
 *  (it is a prompt-registry var, not a provider field), the exact shape the
 *  build-prompt false positives reproduced. */
const JIRA: TaskUniverse = {
  kind: 'jira',
  fields: [
    { key: 'key', label: 'Key' },
    { key: 'summary', label: 'Summary' },
    { key: 'description', label: 'Description' },
  ],
};

const lint = async (config: Record<string, unknown>, task: TaskUniverse | null = JIRA) =>
  lintTemplate(
    [{ key: 'build', nodeTemplateId: 'nt_build', inputMap: {}, config, trigger: undefined }],
    [],
    { nt_build: { kind: 'build', config: {}, key: 'build', isBuiltin: true } },
    task
  );

describe('template-lint — prompt bodies render the registry vocabulary', () => {
  it("the built-in build body's vars pass (the editor-prefill false positives)", async () => {
    // editing the built-in body writes the WHOLE default into config.prompt_body —
    // these four refs were flagged against the graph roots before the registry pass
    const lint1 = await lint({
      prompt_body: [
        `{{run.implementNote}}`,
        ``,
        `{{task.context}}`,
        ``,
        `## Approved plan\n{{plan.approved}}`,
        ``,
        `{{plan.checklist}}`,
      ].join('\n'),
    });
    expect(lint1.error).toBeNull();
    expect(lint1.problems).toEqual([]);
  });

  it('an unregistered token in a prompt body is a save error (§3.5 V4)', async () => {
    const lint1 = await lint({ prompt_body: `Use {{ticket.summary}} as the goal.` });
    expect(lint1.error).toMatch(/unknown prompt variable \{\{ticket\.summary\}\}/);
    expect(lint1.problems[0]?.nodeKey).toBe('build');
    expect(lint1.problems[0]?.ref).toBe('ticket.summary');
  });

  it('a flow-context ref typed into a prompt body fails (§3.5 V8)', async () => {
    const lint1 = await lint({ prompt_body: `Diff summary: {{nodes.plan.output.markdown}}` });
    expect(lint1.error).toMatch(/unknown prompt variable \{\{nodes\.plan\.output\.markdown\}\}/);
  });

  it('the fix_prompt_body knob rides the same registry pass', async () => {
    const lint1 = await lint({ fix_prompt_body: `Fix it. {{dev.message}} {{ci.logs}}` });
    expect(lint1.error).toBeNull();
    const lint2 = await lint({ fix_prompt_body: `{{guidance}}` });
    expect(lint2.error).toMatch(/unknown prompt variable \{\{guidance\}\}/);
  });

  it('the graph-root pass keeps applying to the declarative prompts (agent prompt / decision question)', async () => {
    const lint1 = await lintTemplate(
      [
        {
          key: 'decide',
          nodeTemplateId: 'nt_decide',
          inputMap: {},
          config: { question: `Route by {{task.context}}` },
          trigger: undefined,
        },
        { key: 'ag', nodeTemplateId: 'nt_agent', inputMap: {}, config: {}, trigger: undefined },
      ],
      [],
      {
        nt_decide: { kind: 'decision', config: {}, key: 'decision', isBuiltin: false },
        nt_agent: { kind: 'agent', config: {}, key: 'agent', isBuiltin: false },
      },
      JIRA
    );
    expect(lint1.error).toMatch(/not "context"/);
  });

  it("the agent's instance config.prompt override keeps its graph-ref lint", async () => {
    const lint1 = await lintTemplate(
      [
        {
          key: 'ag',
          nodeTemplateId: 'nt_agent',
          inputMap: {},
          config: { prompt: `Work on {{nodes.ghost.output.markdown}}` },
          trigger: undefined,
        },
      ],
      [],
      { nt_agent: { kind: 'agent', config: {}, key: 'agent', isBuiltin: false } },
      JIRA
    );
    expect(lint1.error).toMatch(/references unknown node "ghost"/);
  });
});
