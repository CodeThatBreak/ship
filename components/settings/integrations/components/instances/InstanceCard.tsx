'use client';
import { useCallback } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { CheckCircle2, Pencil, PlugZap, Trash2, XCircle } from 'lucide-react';
import type { InstanceRow, TestResult } from '../../types';
import { instanceLabelsOf } from '../../utils/buildInstancePatchPayload';

export function InstanceCard({
  icon,
  instance,
  onTest,
  onEdit,
  onDelete,
  testing,
  deleting = false,
  testResult,
  children,
}: {
  icon: React.ReactNode;
  instance: InstanceRow;
  onTest?: (id: string) => void;
  /** When set, an edit button opens the caller's edit modal for this instance. */
  onEdit?: (id: string) => void;
  onDelete: (id: string) => void;
  testing?: boolean;
  deleting?: boolean;
  testResult?: TestResult;
  /** Optional detail section rendered under the header row, inside this card. */
  children?: React.ReactNode;
}) {
  const handleTest = useCallback(() => {
    if (onTest) onTest(instance.id);
  }, [onTest, instance.id]);
  const handleDelete = useCallback(() => onDelete(instance.id), [onDelete, instance.id]);
  const handleEdit = useCallback(() => {
    if (onEdit) onEdit(instance.id);
  }, [onEdit, instance.id]);
  const labels = instanceLabelsOf(instance);

  return (
    <Card className="flex flex-col px-4 py-3">
      <div className="flex flex-row items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium text-[13.5px] truncate leading-tight">
              {instance.name || instance.baseUrl}
            </span>
            {testResult &&
              (testResult.ok ? (
                <Badge className="bg-success/10 text-success shrink-0">
                  <CheckCircle2 size={11} /> connected
                </Badge>
              ) : (
                <Badge variant="destructive" className="shrink-0">
                  <XCircle size={11} /> failed
                </Badge>
              ))}
          </div>
          <div className="flex items-center gap-2 mt-1 min-w-0">
            <span className="text-muted-foreground text-[12px] font-mono truncate">{instance.baseUrl}</span>
            {instance.email && <span className="text-muted-foreground text-[12px] truncate">{instance.email}</span>}
            <Badge variant="outline" className="font-mono text-[10.5px] shrink-0">
              {instance.tokenMasked}
            </Badge>
          </div>
          {labels.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {labels.map(label => (
                <Badge key={label} variant="outline" className="text-[10.5px] shrink-0">
                  {label}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {testResult && !testResult.ok && (
          <span className="text-destructive text-[11.5px] max-w-[220px] truncate" title={testResult.detail}>
            {testResult.detail}
          </span>
        )}
        <div className="flex items-center gap-0.5 shrink-0">
          {onTest && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Test connection"
                    onClick={handleTest}
                    disabled={testing}
                  />
                }
              >
                {testing ? <Spinner /> : <PlugZap size={14} className="text-muted-foreground" />}
              </TooltipTrigger>
              <TooltipContent>Test connection</TooltipContent>
            </Tooltip>
          )}
          {onEdit && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Edit instance"
                    className="text-muted-foreground"
                    onClick={handleEdit}
                  />
                }
              >
                <Pencil size={14} className="text-muted-foreground" />
              </TooltipTrigger>
              <TooltipContent>Edit instance</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Remove instance"
                  className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  onClick={handleDelete}
                  disabled={deleting}
                />
              }
            >
              <Trash2 size={14} />
            </TooltipTrigger>
            <TooltipContent>Remove instance</TooltipContent>
          </Tooltip>
        </div>
      </div>
      {children && <div className="border-t mt-0.5 pt-2.5">{children}</div>}
    </Card>
  );
}
