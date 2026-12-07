// @vitest-environment jsdom

import '@/tests/setupDom';
import { render, screen, fireEvent, within } from '@testing-library/react';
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
  dataBlocks: [
    {
      id: 'diff',
      notice: 'The MR diff is omitted — the agent can derive it from the repository.',
      text: 'Diff:\n{{mr.diff}}',
    },
    {
      id: 'mrComments',
      notice: 'The comments are omitted — the agent cannot read MR discussions.',
      text: 'Comments:\n{{mr.comments}}',
    },
  ],
};

const field = { key: 'prompt_body', label: 'Prompt body' };

const renderField = (overrides: Partial<Parameters<typeof PromptSectionField>[0]> = {}) =>
  render(
    <PromptSectionField field={field} value={undefined} section={section} onBodyChange={vi.fn()} {...overrides} />
  );

/** One reference card's scope, found through its disclosure header — the
 *  badge assertions ("locked" / "omitted for this node") must not leak into
 *  the output contract's card, which carries a "locked" badge of its own. */
const withinCard = (title: RegExp) => {
  const header = screen.getByRole('button', { name: title });
  const card = header.closest('div.border');
  if (!(card instanceof HTMLElement)) throw new Error(`no card found for ${title}`);
  return within(card);
};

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

  it('run-data blocks render unrendered — id-first, the {{placeholders}} stay intact', async () => {
    const user = userEvent.setup();
    renderField();

    await user.click(screen.getByRole('button', { name: /Include diff \(1\/2\)/ }));
    expect(screen.getByText(/Diff:\s*\{\{mr\.diff\}\}/)).toBeInTheDocument();
    expect(screen.queryByText(/at run time the diff was/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Include mrComments \(2\/2\)/ }));
    expect(screen.getByText(/Comments:\s*\{\{mr\.comments\}\}/)).toBeInTheDocument();
  });

  it('an id\'d block on excluded_data_blocks renders the omitted state and its notice without being opened', async () => {
    const user = userEvent.setup();
    renderField({ excludedDataBlocks: ['diff'] });

    const diffCard = withinCard(/Include diff \(1\/2\)/);
    expect(diffCard.getByText('omitted for this node')).toBeInTheDocument();
    expect(screen.getByText('The MR diff is omitted — the agent can derive it from the repository.')).toBeInTheDocument();
    // the other id'd block, not excluded, stays locked
    expect(withinCard(/Include mrComments \(2\/2\)/).getByText('locked')).toBeInTheDocument();

    // the block stays inspectable: opening it still shows the unrendered text
    await user.click(screen.getByRole('button', { name: /Include diff \(1\/2\)/ }));
    expect(screen.getByText(/Diff:\s*\{\{mr\.diff\}\}/)).toBeInTheDocument();
  });

  it('an id\'d block not on excluded_data_blocks keeps the locked badge and shows no notice', () => {
    renderField({ excludedDataBlocks: ['somethingElse'] });

    expect(withinCard(/Include diff \(1\/2\)/).getByText('locked')).toBeInTheDocument();
    expect(screen.queryByText('omitted for this node')).not.toBeInTheDocument();
    expect(
      screen.queryByText('The comments are omitted — the agent cannot read MR discussions.')
    ).not.toBeInTheDocument();
  });

  it('a block without an id is not excludable — it renders as before, never omitted', () => {
    renderField({
      section: { ...section, dataBlocks: [{ text: 'Diff:\n{{mr.diff}}' }] },
      excludedDataBlocks: ['diff'],
    });

    const card = withinCard(/Run data · re-fetched every run/);
    expect(card.getByText('locked')).toBeInTheDocument();
    expect(card.queryByText('omitted for this node')).not.toBeInTheDocument();
    // no id → no include control
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('id\'d blocks render the include checkbox — checked while riding, unchecked while omitted', () => {
    renderField({ excludedDataBlocks: ['mrComments'] });

    expect(screen.getByRole('checkbox', { name: 'Include diff in the prompt' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Include mrComments in the prompt' })).not.toBeChecked();
  });

  it('toggling a block OFF writes the id into excluded_data_blocks through the companion-key save path, body untouched', async () => {
    const user = userEvent.setup();
    const onBodyChange = vi.fn();
    renderField({ value: 'custom body', onBodyChange });

    await user.click(screen.getByRole('checkbox', { name: 'Include diff in the prompt' }));
    expect(onBodyChange).toHaveBeenCalledTimes(1);
    expect(onBodyChange).toHaveBeenCalledWith('custom body', { excluded_data_blocks: ['diff'] });
  });

  it('toggling an omitted block ON removes the id from the excluded list, keeping the stored order', async () => {
    const user = userEvent.setup();
    const onBodyChange = vi.fn();
    renderField({ excludedDataBlocks: ['mrComments', 'diff'], onBodyChange });

    await user.click(screen.getByRole('checkbox', { name: 'Include diff in the prompt' }));
    expect(onBodyChange).toHaveBeenCalledWith(undefined, { excluded_data_blocks: ['mrComments'] });
  });

  it('toggling a riding block ON when it was never excluded appends the id after the stored ones', async () => {
    const user = userEvent.setup();
    const onBodyChange = vi.fn();
    renderField({ excludedDataBlocks: ['diff'], onBodyChange });

    await user.click(screen.getByRole('checkbox', { name: 'Include mrComments in the prompt' }));
    expect(onBodyChange).toHaveBeenCalledWith(undefined, { excluded_data_blocks: ['diff', 'mrComments'] });
  });

  it('omitted rows stay inspectable with the checkbox in place — the header still opens under a click', async () => {
    const user = userEvent.setup();
    renderField({ excludedDataBlocks: ['diff'] });

    // the include checkbox sits inside the disclosure header's action slot —
    // clicking it must not toggle the block open
    await user.click(screen.getByRole('checkbox', { name: 'Include diff in the prompt' }));
    expect(screen.queryByText(/Diff:\s*\{\{mr\.diff\}\}/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Include diff \(1\/2\)/ }));
    expect(screen.getByText(/Diff:\s*\{\{mr\.diff\}\}/)).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: /Include diff \(1\/2\)/ }));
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
