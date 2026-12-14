/** Which dialog the node-catalog overlay shows (see `TemplateNodesCatalogDialogState`). */
export const TEMPLATE_NODES_CATALOG_DIALOG_KIND = {
  DELETE: 'delete',
  CONFIGURE: 'configure',
} as const;

/** Empty-table copy for the node catalog. */
export const TEMPLATE_NODES_CATALOG_EMPTY_MESSAGE =
  "No nodes yet. Add one to make it available in every template's builder.";

/** Page titles for the create / configure overlay forms. */
export const NODE_OVERLAY_TITLE = {
  ADD: 'New node',
  EDIT: 'Configure node',
} as const;

/** Section ids of the node overlay page — nav targets and dirty tracking. */
export const NODE_FORM_SECTION_ID = {
  IDENTITY: 'identity',
  DEFINITION: 'definition',
} as const;

export type NodeFormSectionId = (typeof NODE_FORM_SECTION_ID)[keyof typeof NODE_FORM_SECTION_ID];
