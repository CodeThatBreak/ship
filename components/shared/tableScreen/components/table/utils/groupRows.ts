import type { ReactNode } from 'react';
import type { TableScreenGroupOption } from '../../../types';

/** One rendered line of a grouped table body: a group header or a data row. */
export type GroupedTableNode<TData> =
  | {
      kind: 'group';
      /** Nesting-path id of the group (option id + key per level). */
      id: string;
      optionId: string;
      /** Header content (the option's `getLabel`, or the key/`emptyLabel`). */
      label: ReactNode;
      /** The bucket key, or `null` for the ungrouped bucket. */
      key: string | null;
      /** Zero-based nesting depth (0 = outermost level). */
      depth: number;
      /** Total rows under this group, across all nested levels. */
      count: number;
      collapsed: boolean;
    }
  | { kind: 'row'; row: TData; rowIndex: number };

type IndexedRow<TData> = { row: TData; rowIndex: number };

const UNGROUPED_LABEL = 'Ungrouped';

/** Natural, case-insensitive key order (so `DEMO-2` precedes `DEMO-10`). */
function compareGroupKeys(option: TableScreenGroupOption<unknown>, a: string | null, b: string | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (option.compareKeys) return option.compareKeys(a, b);
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function groupPathId(parentPath: readonly (string | null)[], optionId: string, key: string | null): string {
  return JSON.stringify([...parentPath, optionId, key]);
}

/**
 * Flattens `rows` into group-header and data-row nodes for the selected
 * grouping levels (outermost first), recursing to any depth. Groups are
 * ordered by each level's `compareKeys` (default: natural key sort,
 * ungrouped last); rows keep their input order and their index in `rows`.
 * A group whose path id is in `collapsedIds` emits only its header. With
 * `showEmptyGroups`, each level also emits its option's `getAllKeys`
 * buckets even when they hold no rows (recursively, under empty parents).
 */
export function buildGroupedNodes<TData>(
  rows: readonly TData[],
  selectedOptions: readonly TableScreenGroupOption<TData>[],
  collapsedIds: ReadonlySet<string> = new Set(),
  showEmptyGroups = false
): GroupedTableNode<TData>[] {
  const indexed: IndexedRow<TData>[] = rows.map((row, rowIndex) => ({ row, rowIndex }));
  if (selectedOptions.length === 0) {
    return indexed.map(({ row, rowIndex }) => ({ kind: 'row', row, rowIndex }));
  }

  const nodes: GroupedTableNode<TData>[] = [];

  const visit = (
    levelRows: readonly IndexedRow<TData>[],
    depth: number,
    parentPath: readonly (string | null)[]
  ): void => {
    const option = selectedOptions[depth];
    if (!option) {
      for (const { row, rowIndex } of levelRows) nodes.push({ kind: 'row', row, rowIndex });
      return;
    }

    const buckets = new Map<string | null, IndexedRow<TData>[]>();
    for (const entry of levelRows) {
      const raw = option.getKey(entry.row)?.trim();
      const key = raw ? raw : null;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(entry);
      else buckets.set(key, [entry]);
    }

    // Seed buckets for known keys that hold no rows here, so every parent
    // (including empty ones) still shows them when empty groups are on.
    if (showEmptyGroups && option.getAllKeys) {
      for (const candidate of option.getAllKeys()) {
        const key = candidate?.trim() ? candidate.trim() : null;
        if (!buckets.has(key)) buckets.set(key, []);
      }
    }

    const sortedKeys = [...buckets.keys()].sort((a, b) =>
      compareGroupKeys(option as TableScreenGroupOption<unknown>, a, b)
    );

    for (const key of sortedKeys) {
      const bucketRows = buckets.get(key) ?? [];
      const id = groupPathId(parentPath, option.id, key);
      const collapsed = collapsedIds.has(id);
      const customLabel =
        key === null
          ? undefined
          : option.getLabel?.(
              key,
              bucketRows.map(entry => entry.row)
            );
      const label = customLabel ?? (key === null ? (option.emptyLabel ?? UNGROUPED_LABEL) : key);
      nodes.push({
        kind: 'group',
        id,
        optionId: option.id,
        label,
        key,
        depth,
        count: bucketRows.length,
        collapsed,
      });
      if (!collapsed) {
        visit(bucketRows, depth + 1, [...parentPath, option.id, key]);
      }
    }
  };

  visit(indexed, 0, []);
  return nodes;
}
