'use client';
import { iconForIconName } from '@/components/templateEditor/icons';

/** The node's name with its own lucide icon (what the builder palette
 *  renders), falling back through the kind — never a generic glyph. */
export const NodeNameCell = ({ icon, kind, nodeKey, name }: { icon: string | null; kind: string; nodeKey: string; name: string }) => {
  const Icon = iconForIconName(icon, kind, nodeKey);
  return (
    <div className="min-w-[220px] max-w-[480px]">
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-grid size-6 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Icon size={12} />
        </span>
        <span className="truncate text-[13px] font-medium">{name}</span>
      </div>
    </div>
  );
};
