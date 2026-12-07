// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  PromptSectionField,
  promptFieldHelp,
  type PromptTemplateSection,
} from '@/components/templateEditor/components/configurator/components/prompt/PromptSectionField';

// the Tiptap editor is stubbed — the section's own behavior (variables /
// run-data / reset / badge / tooltip) is what's under test here
vi.mock('@/components/templateEditor/components/configurator/components/prompt/components/PromptEditor', () => {
  const PromptEditor = ({ value, ariaLabel }: { value: string; ariaLabel?: string }) => (
    <textarea aria-label={ariaLabel} defaultValue={value} readOnly />
  );
  return { PromptEditor };
});

const section: PromptTemplateSection = {
  key: 'resolve',
  label: 'Fix the issue',
  description: '',
  variables: ['dev.message', 'run.branch', 'engine.contract'],
  variableDefs: [
    {
      name: 'dev.message',
      label: 'Your message',
      description: 'What the developer typed on the flow chat.',
      group: 'dev',
      internal: false,
    },
    {
      name: 'run.branch',
      label: 'Branch',
      description: 'The branch the run works on.',
      group: 'run',
      internal: false,
    },
    {
      name: 'engine.contract',
      label: 'Output contract',
      description: 'The locked format block.',
      group: 'engine',
      internal: true,
    },
  ],
  body: 'Fix {{dev.message}} on {{run.branch}}.',
  engineRules: 'Never force-push.',
  outputContract: '## RESULT\n{{reply}}',
  dataBlocks: ['Diff:\n{{mr.diff}}', 'Comments:\n{{mr.comments}}'],
};

const field = { key: 'prompt_body', label: 'Prompt body' };

const renderField = (overrides: Partial<Parameters<typeof PromptSectionField>[0]> = {}) =>
  render(
    <PromptSectionField field={field} value={undefined} section={section} onBodyChange={vi.fn()} {...overrides} />
  );

describe('PromptSectionField', () => {
  it('the variables section lists the shipped defs — name, label, description — with internal ones excluded', async () => {
    const user = userEvent.setup();
    renderField();

    await user.click(screen.getByRole('button', { name: /Variables · appended at run time/ }));

    expect(screen.getByText('{{dev.message}}')).toBeInTheDocument();
    expect(screen.getByText('Your message')).toBeInTheDocument();
    expect(screen.getByText('What the developer typed on the flow chat.')).toBeInTheDocument();
    expect(screen.getByText('{{run.branch}}')).toBeInTheDocument();
    expect(screen.queryByText('{{engine.contract}}')).not.toBeInTheDocument();
  });

  it('declarative prompts (no shipped defs) show the flow-context empty state', async () => {
    const user = userEvent.setup();
    renderField({ section: undefined });

    await user.click(screen.getByRole('button', { name: /Variables · appended at run time/ }));
    expect(screen.getByText('This prompt uses flow-context variables — type @ to see them.')).toBeInTheDocument();
  });

  it('run-data blocks render unrendered — the {{placeholders}} stay intact', async () => {
    const user = userEvent.setup();
    renderField();

    await user.click(screen.getByRole('button', { name: /Run data · re-fetched every run \(1\/2\)/ }));
    expect(screen.getByText(/Diff:\s*\{\{mr\.diff\}\}/)).toBeInTheDocument();
    expect(screen.queryByText(/at run time the diff was/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run data · re-fetched every run \(2\/2\)/ }));
    expect(screen.getByText(/Comments:\s*\{\{mr\.comments\}\}/)).toBeInTheDocument();
  });

  it('the collapsible sections open even inside a disabled fieldset (locked templates)', () => {
    render(
      <fieldset disabled>
        <PromptSectionField field={field} value={undefined} section={section} onBodyChange={vi.fn()} />
      </fieldset>
    );

    // locked templates can't be edited, but the reference blocks stay readable
    // (fireEvent — user-event refuses ALL pointer events under a disabled
    // fieldset, while browsers only disable the form controls inside it)
    fireEvent.click(screen.getByRole('button', { name: /Variables · appended at run time/ }));
    expect(screen.getByText('{{dev.message}}')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Run data · re-fetched every run \(1\/2\)/ }));
    expect(screen.getByText(/Diff:\s*\{\{mr\.diff\}\}/)).toBeInTheDocument();
  });

  it('a body-only template (no data blocks) renders no run-data row', () => {
    renderField({ section: { ...section, dataBlocks: [] } });
    expect(screen.queryByRole('button', { name: /Run data/ })).not.toBeInTheDocument();
  });

  it('an override shows the Modified badge and a reset that drops the key', async () => {
    const user = userEvent.setup();
    const onBodyChange = vi.fn();
    renderField({ value: 'custom body', onBodyChange });

    expect(screen.getByText('Modified')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset Prompt body to the default' }));
    expect(onBodyChange).toHaveBeenCalledWith(undefined);
  });

  it('without an override there is no Modified badge and no reset', () => {
    renderField();

    expect(screen.queryByText('Modified')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset Prompt body to the default' })).not.toBeInTheDocument();
  });

  it('a declarative default fills the editor when no override exists — badge and reset stay hidden', () => {
    renderField({ section: undefined, defaultValue: 'Catalog prompt body.' });

    expect(screen.getByRole('textbox', { name: 'Prompt body' })).toHaveValue('Catalog prompt body.');
    expect(screen.queryByText('Modified')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset Prompt body to the default' })).not.toBeInTheDocument();
  });

  it('an override wins over the declarative default', () => {
    renderField({ section: undefined, defaultValue: 'Catalog prompt body.', value: 'Override body.' });

    expect(screen.getByRole('textbox', { name: 'Prompt body' })).toHaveValue('Override body.');
    expect(screen.getByText('Modified')).toBeInTheDocument();
  });

  it('the built-in body wins over the declarative default', () => {
    renderField({ defaultValue: 'Catalog prompt body.' });

    expect(screen.getByRole('textbox', { name: 'Prompt body' })).toHaveValue('Fix {{dev.message}} on {{run.branch}}.');
    expect(screen.queryByText('Modified')).not.toBeInTheDocument();
  });

  it('a non-string default is ignored', () => {
    renderField({ section: undefined, defaultValue: { nested: true } });

    expect(screen.getByRole('textbox', { name: 'Prompt body' })).toHaveValue('');
  });

  it('the fallback tooltip is surface-accurate: built-ins take the prompt-variable copy', async () => {
    const user = userEvent.setup();
    renderField();

    await user.hover(screen.getByRole('button', { name: 'About Prompt body' }));
    expect(await screen.findByText(/appends the locked rules and run data at run time/)).toBeInTheDocument();
  });

  it('the fallback tooltip keeps the upstream wording for declarative prompts', async () => {
    const user = userEvent.setup();
    renderField({ section: undefined });

    await user.hover(screen.getByRole('button', { name: 'About Prompt body' }));
    expect(await screen.findByText(/insert an upstream variable/)).toBeInTheDocument();
  });

  it('promptFieldHelp keys on the shipped defs, not on the section alone', () => {
    expect(promptFieldHelp(section)).toMatch(/prompt variable/);
    expect(promptFieldHelp(undefined)).toMatch(/upstream variable/);
    expect(promptFieldHelp({ ...section, variableDefs: [] })).toMatch(/upstream variable/);
  });
});
