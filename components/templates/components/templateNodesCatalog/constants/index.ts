/** Which dialog the node-catalog overlay shows (see `TemplateNodesCatalogDialogState`). */
export const TEMPLATE_NODES_CATALOG_DIALOG_KIND = {
  DELETE: 'delete',
  CONFIGURE: 'configure',
} as const;

/** Empty-table copy for the node catalog. */
export const TEMPLATE_NODES_CATALOG_EMPTY_MESSAGE =
  "No nodes yet. Add one to make it available in every template's builder.";
