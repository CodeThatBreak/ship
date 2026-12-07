import type { EditorNode } from '@/components/templateEditor/types';
import { EDITOR_NODE_KIND } from '../constants/editorGraph';
import { NODE_TYPE_LABELS } from '../constants/editorLabels';

/** Display label for the node-type badge in the configurator header. */
export function nodeTypeLabel(node: Pick<EditorNode, 'kind'>): string {
  const kind = node.kind ?? EDITOR_NODE_KIND.BUILTIN;
  return NODE_TYPE_LABELS[kind] ?? kind;
}
