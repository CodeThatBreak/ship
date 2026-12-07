import 'server-only';

/**
 * Defensive read of the `excluded_data_blocks` knob from a merged config
 * layer (run-data-selection.md §3.2) — the `mcpSourcesOf` precedent
 * (`lib/engine/templates/nodeConfig.ts`): the config *write* path validates
 * against the kind's `configSchema` enum, so a typo is loud at write time;
 * at run time unknown or invalid values bow out (never throw a run down).
 * Only ids the template actually ships count — unknown ids are filtered out,
 * duplicates collapse, and a non-array (or absent) value means "nothing
 * excluded".
 */
export const excludedDataBlocksOf = (
  cfg: Record<string, unknown> | null | undefined,
  allowedIds: readonly string[],
): string[] => {
  const raw = cfg?.excluded_data_blocks;
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(allowedIds);
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && allowed.has(id)))];
};
