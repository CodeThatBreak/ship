/** Which dialog the gallery overlay shows (see `TemplateGalleryDialogState`). */
export const TEMPLATE_GALLERY_DIALOG_KIND = {
  DELETE: 'delete',
  IMPORT: 'import',
  PAYLOAD: 'payload',
} as const;

/** Empty-table copy for the gallery. */
export const TEMPLATE_GALLERY_EMPTY_MESSAGE = 'No templates yet. Duplicate a starter or create one.';
