'use client';
import { useMemo, useState } from 'react';
import { TextAreaField } from '../../../../../../ui/formFields/TextAreaField';
import { jsonEqual } from '@/lib/utils';
import type { EditorNode } from '../../../../../types';
import { StartContractFieldEditor } from './StartContractFieldEditor';
import { START_CONTRACT_EDITOR_UI } from '../constants/startContractEditor';
import {
  buildStartContract,
  contractFieldsOf,
  contextFieldKeyOf,
  parseStartContractDefaultValue,
  parseStartContractSource,
  startFieldsToTs,
  withContextFields,
  type StartContractField,
} from '../utils/startContract';

interface StartContractEditorProps {
  node: EditorNode;
  onChange: (patch: Partial<EditorNode>) => void;
}

/** The start contract's TS-lite source and per-field label/default editor. */
export function StartContractEditor({ node, onChange }: StartContractEditorProps) {
  const nodeConfig = node.config ?? {};
  const contractFields = contractFieldsOf(nodeConfig);
  const waitFor = node.trigger.wait_for;
  const managedContextKey = contextFieldKeyOf(waitFor);

  const [contractSource, setContractSource] = useState(() =>
    startFieldsToTs(contractFields)
  );
  const parsedContract = useMemo(
    () => parseStartContractSource(contractSource),
    [contractSource]
  );

  const commitContract = (nextFields: StartContractField[]) => {
    if (jsonEqual(nextFields, contractFields)) return;
    onChange({ config: { ...nodeConfig, contract: nextFields } });
  };

  const commitSource = (source: string) => {
    const parsedSource = parseStartContractSource(source);
    if (parsedSource.error) return;
    const nextFields = withContextFields(
      buildStartContract(parsedSource.inputs, contractFields),
      waitFor
    );
    commitContract(nextFields);
  };

  const patchField = (fieldKey: string, patch: Partial<StartContractField>) => {
    onChange({
      config: {
        ...nodeConfig,
        contract: contractFields.map(field =>
          field.key === fieldKey ? { ...field, ...patch } : field
        ),
      },
    });
  };

  const updateLabel = (fieldKey: string, label: string) => {
    patchField(fieldKey, { label: label || undefined });
  };

  const updateDefault = (fieldKey: string, rawValue: string) => {
    const field = contractFields.find(candidate => candidate.key === fieldKey);
    if (!field) return;
    patchField(fieldKey, {
      default: parseStartContractDefaultValue(rawValue, field.type),
    });
  };

  return (
    <div className="grid gap-3">
      <TextAreaField
        id={START_CONTRACT_EDITOR_UI.RUN_CONTEXT_ID}
        label="Run context"
        description={
          <>
            Define the fields accepted when a flow starts. Use <code className="font-mono text-info">key: type</code>{' '}
            for required fields or <code className="font-mono text-info">key?: type</code> for optional fields.
          </>
        }
        error={parsedContract.error}
        value={contractSource}
        onChange={setContractSource}
        onBlur={commitSource}
        rows={START_CONTRACT_EDITOR_UI.RUN_CONTEXT_ROWS}
        inputClassName="font-mono text-[12px]"
        placeholder={START_CONTRACT_EDITOR_UI.RUN_CONTEXT_PLACEHOLDER}
      />
      {contractFields.map(field => (
        <StartContractFieldEditor
          key={field.key}
          field={field}
          showDefault={field.key !== managedContextKey}
          onLabelChange={updateLabel}
          onDefaultChange={updateDefault}
        />
      ))}
    </div>
  );
}
