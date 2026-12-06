// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { VariablePopup } from '@/components/templateEditor/components/configurator/components/prompt/components/VariablePopup';
import { VariablesPicker } from '@/components/templateEditor/components/configurator/components/prompt/components/VariablesPicker';
import { PathPopover } from '@/components/templateEditor/conditionBuilder/PathAutocomplete';
import { buildVarGroups, filterVarGroups } from '@/components/templateEditor/variables/groupBuilders';
import { registryVarGroup } from '@/components/templateEditor/variables/registry';
import type { RegistryVar, VarGroup } from '@/components/templateEditor/variables/types';
import type { VarItem } from '@/components/templateEditor/components/configurator/components/prompt/hooks/useVariablePopup';
import type { JsonataPathOption } from '@/components/templateEditor/variables/types';

const REGISTRY: RegistryVar[] = [
  {
    name: 'dev.message',
    label: 'Developer message',
    description: "the developer's typed feedback",
  },
];

/** The hook's flat list (filterVarGroups → {field, group}) rebuilt here. */
function flatItems(groups: VarGroup[], query = ''): VarItem[] {
  return filterVarGroups(groups, query).flatMap(group => group.fields.map(field => ({ field, group })));
}

describe('VariablePopup rows render descriptions (F4)', () => {
  it('registry rows: title = label, subtitle = description, insert = {{name}}', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    const group = registryVarGroup(REGISTRY);
    render(
      <VariablePopup
        position={{ top: 0, left: 0 }}
        items={flatItems([group])}
        query=""
        highlight={0}
        onInsert={onInsert}
        onHover={vi.fn()}
      />
    );

    expect(screen.getByText('Prompt variables')).toBeInTheDocument();
    expect(screen.getByText('Developer message')).toBeInTheDocument();
    expect(screen.getByText("the developer's typed feedback")).toBeInTheDocument();
    expect(screen.getByText('{{dev.message}}')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Developer message/ }));
    expect(onInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        field: expect.objectContaining({ insert: '{{dev.message}}' }),
      })
    );
  });

  it('declarative rows keep their group headers — and now show the description when one exists', () => {
    const groups = buildVarGroups({
      taskFields: [{ key: 'summary', label: 'Task summary', type: 'string' }],
      triggerFields: [{ key: 'payloadId', type: 'string' }],
    });
    render(
      <VariablePopup
        position={{ top: 0, left: 0 }}
        items={flatItems(groups)}
        query=""
        highlight={0}
        onInsert={vi.fn()}
        onHover={vi.fn()}
      />
    );

    expect(screen.getByText('Task')).toBeInTheDocument();
    expect(screen.getByText('Trigger payload')).toBeInTheDocument();
    // the computed description now renders as the row subtitle
    expect(screen.getByText('Task summary', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('{{task.summary}}')).toBeInTheDocument();
    // a field without a description renders no subtitle row: the task row
    // has one (name, type, spacer, description), the trigger row doesn't
    const taskRow = screen.getByRole('button', { name: /summary/ });
    const triggerRow = screen.getByRole('button', { name: /payloadId/ });
    expect(taskRow.querySelectorAll('span')).toHaveLength(4);
    expect(triggerRow.querySelectorAll('span')).toHaveLength(3);
  });
});

describe('VariablesPicker rows render descriptions (F4)', () => {
  it('the mapped-input provenance note shows as the row subtitle', async () => {
    const user = userEvent.setup();
    const onInsert = vi.fn();
    const groups = buildVarGroups({
      upstream: [{ key: 'build', label: 'Build', fields: [{ name: 'plan', type: 'string' }] }],
      inputMap: { blueprint: 'nodes.build.output.blueprint' },
    });
    render(<VariablesPicker groups={groups} onInsert={onInsert} />);

    await user.click(screen.getByRole('button', { name: /Variables/ }));
    expect(screen.getByText('mapped: Build · output.blueprint')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /blueprint/ }));
    expect(onInsert).toHaveBeenCalledWith('{{input.blueprint}}');
  });
});

describe('PathPopover options render descriptions (F4)', () => {
  it('the JSONata autocomplete shows the source description under the path', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const options: JsonataPathOption[] = [
      {
        path: 'task.summary',
        group: 'Task',
        type: 'string',
        description: 'Task · summary',
      },
    ];
    render(
      <PathPopover options={options} token="" onPick={vi.fn()} anchor={anchor} highlight={0} setHighlight={vi.fn()} />
    );

    expect(screen.getByText('task.summary')).toBeInTheDocument();
    expect(screen.getByText('Task · summary')).toBeInTheDocument();
  });
});
