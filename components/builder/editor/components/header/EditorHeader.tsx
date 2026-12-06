'use client';
/**
 * The builder's header bar: back link (guarded by the confirm dialog), the
 * template title — a button that opens the flow-settings drawer — plus the
 * flow-settings/save actions (hidden while a read-only built-in is open).
 * Undo/redo live in the canvas's bottom-center dock (BuilderFlow), not here.
 */
import { ArrowLeft, Lock, Pencil, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

export interface EditorHeaderProps {
  template: {
    id: string;
    name: string;
    isBuiltin: boolean;
  };
  readonly: boolean;
  dirty: boolean;
  saving: boolean;
  onBack: () => void;
  onOpenSettings: () => void;
  onSave: () => void;
}

export function EditorHeader({ template, readonly, dirty, saving, onBack, onOpenSettings, onSave }: EditorHeaderProps) {
  return (
    <header className="h-12 shrink-0 flex items-center gap-2 px-4 border-b border-border bg-card">
      <Button
        variant="link"
        size="sm"
        className="text-muted-foreground hover:text-primary px-0 text-xs"
        onClick={onBack}
      >
        <ArrowLeft className="size-3" /> Templates
      </Button>
      <div className="min-w-0 flex items-center gap-1.5">
        {readonly ? (
          <h1 className="text-[14.5px] font-semibold m-0 leading-tight flex items-center gap-2 truncate">
            {template.name}
            <Badge className="bg-info/10 text-info">
              <Lock size={9} className="mr-0.5" />
              built-in
            </Badge>
          </h1>
        ) : (
          <Button variant="ghost" size="sm" className="font-semibold truncate px-1.5 text-xs" onClick={onOpenSettings}>
            <span className="truncate">{template.name}</span>
            <Pencil className="size-3 text-muted-foreground" />
          </Button>
        )}
      </div>
      <div className="flex-1" />
      {readonly ? (
        <span className="text-[11.5px] text-muted-foreground flex items-center gap-1.5">
          <Lock size={11} /> read-only —{' '}
          <button type="button" className="underline" onClick={onBack}>
            duplicate in the gallery
          </button>{' '}
          to edit
        </span>
      ) : null}

      {!readonly && (
        <Button size="xs" disabled={!dirty || saving} onClick={onSave}>
          {saving ? <Spinner /> : <Save size={13} />} Save
        </Button>
      )}
    </header>
  );
}
