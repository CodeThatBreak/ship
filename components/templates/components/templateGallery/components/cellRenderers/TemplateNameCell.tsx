'use client';
import Link from 'next/link';
import { Workflow } from 'lucide-react';

/** The template's name as a link to its editor, with the workflow icon tile. */
export const TemplateNameCell = ({ id, name }: { id: string; name: string }) => (
  <div className="min-w-[220px] max-w-[420px]">
    <Link href={`/templates/${id}`} className="group/name flex min-w-0 items-center gap-2">
      <span className="inline-grid size-6 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Workflow size={12} />
      </span>
      <span className="truncate text-[13px] font-medium group-hover/name:underline">{name}</span>
    </Link>
  </div>
);
