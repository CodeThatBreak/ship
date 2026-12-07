import { describe, expect, it } from 'vitest';
import { filterVarGroups } from '@/components/templateEditor/variables/groupBuilders';
import { registryVarGroup, registryVarProblems } from '@/components/templateEditor/variables/registry';
import type { RegistryVar } from '@/components/templateEditor/variables/types';

/**
 * The registry variable universe (§3.7): the built-in prompt bodies' flat
 * vocabulary and the token lint that flags flow-context refs typed into
 * them (F3.2 — the flow-context popover's refs don't resolve in built-in
 * bodies; they were offered anyway and never linted).
 */
const REGISTRY: RegistryVar[] = [
  {
    name: 'dev.message',
    label: 'Developer message',
    description: "the developer's typed feedback",
  },
  {
    name: 'task.context',
    label: 'Task context',
    description: 'the full task the flow addresses',
  },
];

describe("registryVarGroup — the built-in bodies' popover vocabulary", () => {
  const group = registryVarGroup(REGISTRY);

  it('one flat group — the registry is a single namespace, no clusters', () => {
    expect(group.id).toBe('registry');
    expect(group.title).toBe('Prompt variables');
    expect(group.fields).toHaveLength(2);
  });

  it('rows carry label as title, description as subtitle, {{name}} as insert', () => {
    expect(group.fields[0]).toEqual({
      name: 'Developer message',
      description: "the developer's typed feedback",
      insert: '{{dev.message}}',
    });
    expect(group.fields[1].insert).toBe('{{task.context}}');
  });

  it('search filters across label and description', () => {
    expect(filterVarGroups([group], 'feedback')[0].fields).toHaveLength(1);
    expect(filterVarGroups([group], 'feedback')[0].fields[0].insert).toBe('{{dev.message}}');
    expect(filterVarGroups([group], 'zzz')[0]).toBeUndefined();
  });
});

describe("registryVarProblems — built-in bodies lint against the template's registry", () => {
  it('a registered token is clean', () => {
    expect(registryVarProblems('Use {{dev.message}} as guidance.', REGISTRY)).toEqual({});
  });

  it('whitespace inside the braces does not matter', () => {
    expect(registryVarProblems('Use {{ dev.message }}.', REGISTRY)).toEqual({});
  });

  it('a flow-context ref in a built-in body is flagged with a reason', () => {
    expect(registryVarProblems('Summarize {{task.summary}}.', REGISTRY)).toEqual({
      'task.summary': '{{task.summary}} is not a prompt variable of this node',
    });
  });

  it('mixed body — only the unregistered tokens are flagged', () => {
    expect(registryVarProblems('{{task.context}} then {{mr.diff}} then {{nodes.build.output.plan}}', REGISTRY)).toEqual(
      {
        'mr.diff': '{{mr.diff}} is not a prompt variable of this node',
        'nodes.build.output.plan': '{{nodes.build.output.plan}} is not a prompt variable of this node',
      }
    );
  });
});
