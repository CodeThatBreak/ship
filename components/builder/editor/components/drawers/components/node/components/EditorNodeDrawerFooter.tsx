'use client';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SheetFooter } from '@/components/ui/sheet';
import type { EditorNode } from '@/components/templateEditor/types';

export function EditorNodeDrawerFooter({
  node,
  readonly,
  onRemove,
}: {
  node: EditorNode;
  readonly: boolean;
  onRemove: (node: EditorNode) => void;
}) {
  if (readonly) return null;

  return (
    <SheetFooter className="justify-end">
      <Button
        variant="ghost"
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={() => onRemove(node)}
      >
        <Trash2 size={13} /> Remove node
      </Button>
    </SheetFooter>
  );
}
