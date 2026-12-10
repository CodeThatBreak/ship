'use client';
import { useCallback, useMemo } from 'react';
import { composeModelChoice, parseModelSpec } from '@/lib/modelSpec';
import type { ModelChoice } from '@/types/modelSpec';
import type { Settings } from '../../context';
import { useModels } from '@/components/chat/hooks/useModels';
import { usePatchSettings } from './usePatchSettings';

/**
 * The default-model pick. The stored spec ("<id>[param=value,…]") is parsed
 * into a structured choice so the selector can edit the model AND its
 * parameters; saves compose it back to the wire spec (empty = account
 * default). `source` carries the catalog health for the fallback note.
 */
export function useDefaultModel(settings: Settings) {
  const models = useModels();
  const patch = usePatchSettings();
  const { mutate } = patch;

  const { choice, source } = useMemo(() => {
    const parsed = parseModelSpec(settings.defaultModel);
    const choice: ModelChoice | null = parsed
      ? {
          id: parsed.id,
          ...(parsed.params?.length
            ? { params: Object.fromEntries(parsed.params.map(p => [p.id, p.value])) }
            : {}),
        }
      : null;
    return { choice, source: models?.source ?? null };
  }, [models, settings.defaultModel]);

  const save = useCallback(
    (
      value: ModelChoice | null,
      handlers?: { onSuccess?: () => void; onError?: (e: Error) => void }
    ) => {
      mutate({ defaultModel: composeModelChoice(value) }, handlers);
    },
    [mutate]
  );

  return { choice, source, save, isPending: patch.isPending };
}
