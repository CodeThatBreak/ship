import { KIND_LABELS } from '@/components/templateEditor/draft';
import { EDITOR_NODE_KIND } from './editorGraph';

/** Node-type badge copy — the palette's proper labels, not the raw kind key. */
export const NODE_TYPE_LABELS: Record<string, string> = {
  ...KIND_LABELS,
  [EDITOR_NODE_KIND.BUILTIN]: 'Built-in',
};
