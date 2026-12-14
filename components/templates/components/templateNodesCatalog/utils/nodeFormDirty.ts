import { NODE_FORM_SECTION_ID, type NodeFormSectionId } from '../constants';
import type { NodeFormState } from '@/types/templates';

/**
 * Sections of the node overlay form whose values differ between the
 * baseline (the loaded row, or the boilerplate seed on create) and the
 * current draft — drives the nav's dirty dots and the header's
 * "Unsaved changes" pill. Identity compares field-by-field; the definition
 * is a JSONB config object, so it compares by JSON.
 */
export const dirtyNodeFormSections = (
  baseline: NodeFormState,
  current: NodeFormState
): readonly NodeFormSectionId[] => {
  const sections: NodeFormSectionId[] = [];
  if (
    baseline.name !== current.name ||
    baseline.description !== current.description ||
    baseline.kind !== current.kind
  ) {
    sections.push(NODE_FORM_SECTION_ID.IDENTITY);
  }
  if (JSON.stringify(baseline.config) !== JSON.stringify(current.config)) {
    sections.push(NODE_FORM_SECTION_ID.DEFINITION);
  }
  return sections;
};
