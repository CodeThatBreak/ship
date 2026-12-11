// @vitest-environment jsdom

import '@/tests/setupDom';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BuildModal } from '@/components/tasks/buildModal/BuildModal';
import { RUN_MODE } from '@/constants/execution';
import type { LiveTask, RepoSummary, TemplateOption } from '@/types/tasks';

const startBuild = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/components/tasks/hooks/useStartBuild', () => ({
  useStartBuild: () => ({ mutate: startBuild, isPending: false, error: null }),
}));

vi.mock('@/components/shared/Modal', () => {
  const Modal = ({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) => (
    <section>
      <h1>{title}</h1>
      {children}
      {footer}
    </section>
  );
  return { Modal };
});

const task: LiveTask = {
  type: 'jira',
  id: '1',
  key: 'DEV-1',
  summary: 'Fix feed',
  description: '',
  status: 'Open',
  issueType: 'Task',
  priority: 'Medium',
  canonicalStatus: 'todo',
  canonicalPriority: 'medium',
  canonicalIssueType: 'task',
  externalUrl: 'https://jira.example/DEV-1',
  parentKey: '',
  fields: {},
  raw: {},
};

const templates: TemplateOption[] = [
  {
    id: 'tpl-1',
    name: 'Demo flow',
    startFields: [
      { key: 'hello', label: 'Hello', type: 'string', required: true },
      { key: 'count', label: 'Count', type: 'number', required: false, default: 0 },
    ],
  },
];

const repos: RepoSummary[] = [
  {
    id: 'repo-1',
    name: 'DevFlow',
    cloudUrl: 'https://github.com/acme/devflow',
    localPath: null,
  },
];

function renderBuildModal(repoOptions: RepoSummary[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <BuildModal
        task={task}
        repos={repoOptions}
        templates={templates}
        defaultMode={RUN_MODE.CLOUD}
        defaultTemplateId="tpl-1"
        onClose={() => undefined}
      />
    </QueryClientProvider>
  );
}

describe('BuildModal Start values', () => {
  it("renders the selected template's contract and option labels", () => {
    renderBuildModal([]);

    expect(screen.getByRole('heading', { name: 'Start build' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Hello' })).toHaveValue('');
    expect(screen.getByRole('spinbutton', { name: 'Count' })).toHaveValue(0);

    const templateSelect = screen.getByRole('combobox', { name: 'Flow template' });
    expect(templateSelect).toHaveTextContent('Demo flow');
    expect(templateSelect).not.toHaveTextContent('tpl-1');

    const modeSelect = screen.getByRole('combobox', { name: 'Execution mode' });
    expect(modeSelect).toHaveTextContent('Cloud agent');
    expect(modeSelect).not.toHaveTextContent('cloud');
  });

  it('dispatches selections and shows reducer-backed inline validation errors', async () => {
    startBuild.mockClear();
    const user = userEvent.setup();
    renderBuildModal(repos);

    await user.click(screen.getByRole('combobox', { name: 'Repository' }));
    await user.click(await screen.findByRole('option', { name: 'DevFlow on github.com' }));
    await user.click(screen.getByRole('button', { name: 'Start build' }));

    const helloInput = screen.getByRole('textbox', { name: 'Hello' });
    expect(helloInput).toBeInvalid();
    expect(helloInput).toHaveAccessibleDescription(/required/);
    expect(screen.getByText('missing required value "hello"')).toBeInTheDocument();
    expect(startBuild).not.toHaveBeenCalled();
  });
});
