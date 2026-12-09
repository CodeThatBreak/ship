'use client';
import { isNodeKind } from '../../../../constants';

/** The node's declarative kind as plain text (not a badge — the scope badge
 *  is the row's one visual marker; the kind glyph already carries this for
 *  custom nodes). An unrecognized kind renders the placeholder. */
export const NodeKindCell = ({ kind }: { kind: string }) => (
  <span className="text-[12px] text-muted-foreground">{isNodeKind(kind) ? kind : '—'}</span>
);
