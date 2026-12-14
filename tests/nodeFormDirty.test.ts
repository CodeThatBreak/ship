import { describe, expect, it } from 'vitest';
import { dirtyNodeFormSections } from '@/components/templates/components/templateNodesCatalog/utils/nodeFormDirty';
import { NODE_FORM_SECTION_ID } from '@/components/templates/components/templateNodesCatalog/constants';
import type { NodeFormState } from '@/types/templates';

const baselineForm = (overrides: Partial<NodeFormState> = {}): NodeFormState => ({
  name: 'Summarize diff',
  description: 'Summarizes a diff',
  kind: 'agent',
  config: { model: 'opus', prompt: 'Summarize this diff' },
  ...overrides,
});

describe('dirtyNodeFormSections', () => {
  it('reports no dirty sections for an untouched draft', () => {
    expect(dirtyNodeFormSections(baselineForm(), baselineForm())).toEqual([]);
  });

  it('marks Identity dirty when name, description or kind changes', () => {
    expect(dirtyNodeFormSections(baselineForm(), baselineForm({ name: 'Other' }))).toEqual([
      NODE_FORM_SECTION_ID.IDENTITY,
    ]);
    expect(dirtyNodeFormSections(baselineForm(), baselineForm({ description: 'Other' }))).toEqual([
      NODE_FORM_SECTION_ID.IDENTITY,
    ]);
    expect(dirtyNodeFormSections(baselineForm(), baselineForm({ kind: 'script' }))).toEqual([
      NODE_FORM_SECTION_ID.IDENTITY,
    ]);
  });

  it('marks Definition dirty when the config changes', () => {
    expect(dirtyNodeFormSections(baselineForm(), baselineForm({ config: { model: 'sonnet' } }))).toEqual([
      NODE_FORM_SECTION_ID.DEFINITION,
    ]);
  });

  it('marks both sections dirty, in page order, when identity and config change', () => {
    expect(dirtyNodeFormSections(baselineForm(), baselineForm({ name: 'Other', config: { model: 'sonnet' } }))).toEqual(
      [NODE_FORM_SECTION_ID.IDENTITY, NODE_FORM_SECTION_ID.DEFINITION]
    );
  });
});
