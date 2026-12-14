'use client';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SecretRow } from './SecretRow';
import { SecretUsageCode } from './SecretUsageCode';

/**
 * The set secrets as one bordered panel: a header row (title + add action)
 * over divider-separated rows. Values are write-only — the server never
 * returns them, so rows show only the fixed mask; there is deliberately no
 * view/copy affordance like an env-var panel would offer.
 */
export const SecretsList = ({
  secrets,
  pending,
  onAdd,
  onEdit,
  onDelete,
}: {
  secrets: string[];
  pending: boolean;
  onAdd: () => void;
  onEdit: (name: string) => void;
  onDelete: (name: string) => void;
}) => (
  <div className="overflow-hidden rounded-lg border border-border bg-background/60">
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="text-[13px] font-medium">Secrets</div>
      <Button size="sm" variant="outline" onClick={onAdd}>
        <Plus size={13} /> Add secret
      </Button>
    </div>
    <div className="divide-y divide-border border-t border-border">
      {secrets.length === 0 ? (
        <p className="px-4 py-3 text-muted-foreground text-[12px]">
          No secrets set yet. Http nodes can&apos;t interpolate <SecretUsageCode /> values.
        </p>
      ) : (
        secrets.map(secretName => (
          <SecretRow key={secretName} name={secretName} pending={pending} onEdit={onEdit} onDelete={onDelete} />
        ))
      )}
    </div>
  </div>
);
