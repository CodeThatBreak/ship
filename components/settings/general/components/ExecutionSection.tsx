'use client';
import { useCallback } from 'react';
import type { Settings } from '../../context';
import type { ModelChoice } from '@/types/modelSpec';
import { useDefaultMode } from '../hooks/useDefaultMode';
import { useDefaultModel } from '../hooks/useDefaultModel';
import { DefaultModelFields } from './DefaultModelFields';
import { ModeCascade } from './ModeCascade';

/**
 * Settings → Agent execution: the harness → mode cascade and the default
 * model — the field body of the page's Agent execution overlay section.
 * Every pick saves immediately (no page-level submit). Local-agent options
 * moved to Integrations → Harness.
 */
export const ExecutionSection = ({
  settings,
  onError,
}: {
  settings: Settings;
  onError: (e: string | null) => void;
}) => {
  const mode = useDefaultMode(settings);
  const model = useDefaultModel(settings);
  const { saveHarness: saveModeHook, saveMode: saveModeValue } = mode;
  const { save: saveModelHook } = model;
  const isModePending = mode.isPending;

  // stable bridge from the cascade's callbacks onto the page error alert
  const saveHarness = useCallback(
    (key: string) => {
      saveModeHook(key, {
        onSuccess: () => onError(null),
        onError: e => onError(e.message),
      });
    },
    [saveModeHook, onError]
  );
  const saveMode = useCallback(
    (key: string, value: string) => {
      saveModeValue(key, value, {
        onSuccess: () => onError(null),
        onError: e => onError(e.message),
      });
    },
    [saveModeValue, onError]
  );
  const saveModel = useCallback(
    (value: ModelChoice | null) => {
      saveModelHook(value, {
        onSuccess: () => onError(null),
        onError: e => onError(e.message),
      });
    },
    [saveModelHook, onError]
  );

  return (
    <>
      <ModeCascade
        harnesses={mode.harnesses}
        selectedKey={settings.defaultHarness || null}
        savedMode={settings.defaultExecutionMode}
        saving={isModePending}
        onSaveHarness={saveHarness}
        onSaveMode={saveMode}
      />
      <DefaultModelFields choice={model.choice} source={model.source} saving={model.isPending} onSave={saveModel} />
    </>
  );
};
