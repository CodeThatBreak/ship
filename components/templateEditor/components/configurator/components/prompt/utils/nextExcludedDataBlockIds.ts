/**
 * The next `excluded_data_blocks` list after one run-data block's include
 * checkbox toggles (run-data-selection.md §3.5, D9): checking the box
 * (`include`) removes the id in place; unchecking (omitting) appends it —
 * the stored array's order stays stable, never reordered. The list stays a
 * plain string array; invalid entries are filtered only when reading (the
 * `excludedDataBlockIdsOf` posture), so the caller passes the already-read
 * id list.
 */
export const nextExcludedDataBlockIds = (
  current: readonly string[],
  id: string,
  include: boolean
): string[] => {
  if (include) return current.filter(existing => existing !== id);
  return current.includes(id) ? [...current] : [...current, id];
};
