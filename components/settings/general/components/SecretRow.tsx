'use client';
import { useCallback, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SECRET_VALUE_MASK } from '../constants';

/**
 * One set secret inside the bordered secrets list: mono name at left, the
 * fixed value mask right-aligned (values are write-only, so no view/copy),
 * plus an edit action and a two-step inline delete at the row's end (the
 * trash button flips into Confirm/Cancel before the real delete fires).
 */
export const SecretRow = ({
  name,
  pending,
  onEdit,
  onDelete,
}: {
  name: string;
  pending?: boolean;
  onEdit: (name: string) => void;
  onDelete: (name: string) => void;
}) => {
  const [confirming, setConfirming] = useState(false);

  // stable callbacks built in the row so the list maps primitives only
  const edit = useCallback(() => onEdit(name), [onEdit, name]);
  const del = useCallback(() => onDelete(name), [onDelete, name]);
  const askDelete = useCallback(() => setConfirming(true), []);
  const cancel = useCallback(() => setConfirming(false), []);

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="min-w-0 truncate font-mono text-[13px] leading-tight">{name}</span>
      <span
        aria-hidden="true"
        className="ml-auto shrink-0 font-mono text-[11px] tracking-[0.25em] text-muted-foreground"
      >
        {SECRET_VALUE_MASK}
      </span>
      <span className="sr-only">value set</span>
      <div className="flex shrink-0 items-center gap-0.5">
        {confirming ? (
          <>
            <Button size="xs" variant="destructive" disabled={pending} onClick={del}>
              Confirm
            </Button>
            <Button size="xs" variant="ghost" disabled={pending} onClick={cancel}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Edit ${name}`}
                    disabled={pending}
                    onClick={edit}
                  />
                }
              >
                <Pencil size={14} className="text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent>Edit secret</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Delete ${name}`}
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    disabled={pending}
                    onClick={askDelete}
                  />
                }
              >
                <Trash2 size={14} />
              </TooltipTrigger>
              <TooltipContent>Delete secret</TooltipContent>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  );
};
