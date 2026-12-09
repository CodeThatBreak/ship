'use client';
import { fmtDate } from '@/lib/format';

/** The template's last-updated date; an absent date renders the placeholder. */
export const TemplateUpdatedCell = ({ updatedAt }: { updatedAt: string }) => (
  <span className="text-[12px] text-muted-foreground">{fmtDate(updatedAt) || '—'}</span>
);
