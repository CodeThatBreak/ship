'use client';
/**
 * The delivery repo picker (with its loading, error and empty states).
 */
import { Field, FieldLabel } from '../../../../ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../../ui/select';
import { Skeleton } from '../../../../ui/skeleton';
import { SettingsRepositoriesPath } from '@/components/shared/settingsPathLinks';
import type { Repo } from '@/types/repos';
import { repoLabel } from '../webhookPayloadUtils';

export interface WebhookRepoFieldProps {
  repos: Repo[];
  repo: Repo | null;
  pending: boolean;
  error: boolean;
  onChange: (id: string | null) => void;
}

export function WebhookRepoField({ repos, repo, pending, error, onChange }: WebhookRepoFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor="webhook-repo">Repo</FieldLabel>
      {pending ? (
        <Skeleton className="h-9 rounded-lg" />
      ) : error ? (
        <p className="text-[12px] text-destructive m-0">Couldn&apos;t load repos.</p>
      ) : repos.length === 0 ? (
        <div
          className="flex h-9 flex-wrap items-center gap-x-1 rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
          aria-disabled
        >
          no repos imported yet — add one in <SettingsRepositoriesPath />
        </div>
      ) : (
        <Select value={repo?.id ?? ''} onValueChange={onChange}>
          <SelectTrigger id="webhook-repo" className="w-full rounded-lg border-border bg-card" aria-label="Repo">
            <SelectValue>{repo ? repoLabel(repo) : ''}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {repos.map(r => (
              <SelectItem key={r.id} value={r.id}>
                {repoLabel(r)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}
