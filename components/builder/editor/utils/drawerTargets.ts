import { nodeRelationships } from '@/components/templateEditor/types';
import type { IncomingLink } from '@/components/templateEditor/components/configurator/NodeConfigurator';
import type { Draft } from '@/components/templateEditor/draft';

/**
 * What the drawer stack is currently pointed at: the configuring node (with
 * its incoming links + isolation lock) and the editing edge.
 */
export function resolveDrawerTargets(draft: Draft, nodeDrawer: string | null, edgeDrawer: number | null) {
  const configuring = nodeDrawer != null ? (draft.nodes.find(n => n.key === nodeDrawer) ?? null) : null;
  const editingEdge = edgeDrawer != null ? (draft.edges[edgeDrawer] ?? null) : null;
  const relationships = nodeRelationships(draft.nodes, draft.edges);
  const configuringLocked = configuring ? (relationships[configuring.key]?.isolated ?? false) : false;
  const configuringIncoming: IncomingLink[] = configuring
    ? draft.edges
        .map((edge, edgeIndex) => ({
          edge,
          edgeIndex,
          source: draft.nodes.find(n => n.key === edge.from) ?? null,
        }))
        .filter(l => l.edge.to === configuring.key && l.source)
    : [];
  return { configuring, editingEdge, configuringLocked, configuringIncoming };
}
