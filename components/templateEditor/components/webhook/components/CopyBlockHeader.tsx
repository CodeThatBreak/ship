'use client';
/**
 * A code block's title row with its copy action.
 */
import { Check, Copy } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { FieldTitle } from '../../../../ui/field';

export interface CopyBlockHeaderProps {
  label: string;
  copied: boolean;
  onCopy: () => void;
}

export function CopyBlockHeader({ label, copied, onCopy }: CopyBlockHeaderProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <FieldTitle>{label}</FieldTitle>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground hover:text-foreground shrink-0"
        title={`Copy ${label.toLowerCase()}`}
        onClick={onCopy}
      >
        {copied ? <Check size={11} className="text-success" /> : <Copy size={11} />}
      </Button>
    </div>
  );
}
