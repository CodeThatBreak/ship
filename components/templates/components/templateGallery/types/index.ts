import type { TemplateRow } from '@/types/templates';
import { TEMPLATE_GALLERY_DIALOG_KIND } from '../constants';

/** The single dialog currently open (`null` = none). Renders via `TemplateGalleryOverlay`. */
export type TemplateGalleryDialogState =
  | {
      kind: typeof TEMPLATE_GALLERY_DIALOG_KIND.DELETE;
      template: TemplateRow;
      busy: boolean;
      errorMessage: string | null;
    }
  | {
      kind: typeof TEMPLATE_GALLERY_DIALOG_KIND.IMPORT;
    }
  | {
      kind: typeof TEMPLATE_GALLERY_DIALOG_KIND.PAYLOAD;
      template: TemplateRow;
    }
  | null;
