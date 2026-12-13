import 'server-only';

/** The id-bearing face of a plan-step row the progress matchers read. */
export interface PlanStepRefRow {
  id: string;
  metaId: string | null;
}

/**
 * The ONE plan-step id matcher (T14): a ref matches a row by its agent
 * meta id (`metaId`, the id the plan checklist advertises for agent steps)
 * OR by its row id (`id`, what manual steps carry). The fence
 * (`markDone`), the `claim_checklist_progress` tool and the build
 * finalizer all match through here so an advertised id can be checked
 * off on every path — and an id no row carries is unknown on every path.
 */
export const planStepMatchesRefs = (row: PlanStepRefRow, refs: ReadonlySet<string>): boolean =>
  refs.has(row.id) || (row.metaId != null && refs.has(row.metaId));

/** The refs no row carries (by either id form), in report order. */
export const unknownPlanStepRefs = (rows: readonly PlanStepRefRow[], refs: readonly string[]): string[] => {
  const known = new Set<string>();
  for (const row of rows) {
    known.add(row.id);
    if (row.metaId != null) known.add(row.metaId);
  }
  return refs.filter(ref => !known.has(ref));
};
