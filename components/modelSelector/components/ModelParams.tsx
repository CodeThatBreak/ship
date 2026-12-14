import type { ModelParameterDefinition } from '@/components/chat/modelSelector/modelParams';
import { ModelParamRow } from './ModelParamRow';

/**
 * All parameters the selected model exposes (fast mode, effort, …), rendered
 * below the model list. Renders nothing for a model without parameters —
 * the caller drops the separator with it.
 */
export const ModelParams = ({
  paramDefs,
  effectiveParams,
  onSetParam,
}: {
  paramDefs: ModelParameterDefinition[];
  /** defaults overlaid with explicit picks — what the rows preselect */
  effectiveParams: Record<string, string>;
  onSetParam: (def: ModelParameterDefinition, rawValue: string | null) => void;
}) => {
  if (paramDefs.length === 0) return null;

  return (
    <div className="flex flex-col">
      {paramDefs.map(def => (
        <ModelParamRow
          key={def.id}
          def={def}
          effectiveValue={effectiveParams[def.id] ?? ''}
          onSetParam={onSetParam}
        />
      ))}
    </div>
  );
};
