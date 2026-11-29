import { Badge } from '../../../../../../ui/badge';
import { Card } from '../../../../../../ui/card';
import { TextField } from '../../../../../../ui/formFields/TextField';
import { cn } from '@/lib/utils';
import { START_CONTRACT_EDITOR_UI } from '../constants/startContractEditor';
import {
  formatStartContractDefaultValue,
  isStructuredStartContractType,
  type StartContractField,
} from '../utils/startContract';

export function StartContractFieldEditor({
  field,
  showDefault,
  onLabelChange,
  onDefaultChange,
}: {
  field: StartContractField;
  showDefault: boolean;
  onLabelChange: (fieldKey: string, label: string) => void;
  onDefaultChange: (fieldKey: string, value: string) => void;
}) {
  return (
    <Card className="p-2.5 grid gap-1.5">
      <div className="flex items-center gap-2">
        <code className="font-mono text-[12.5px] text-info">{field.key}</code>
        <Badge variant="outline" className="text-[10px]">
          {field.type}
        </Badge>
        {field.required && <Badge className="bg-warning/10 text-warning text-[10px]">required</Badge>}
      </div>
      <div className={cn('grid gap-2', showDefault && 'grid-cols-2')}>
        <TextField
          id={`contract-${field.key}-label`}
          label={<span className="sr-only">Display label for {field.key}</span>}
          value={field.label ?? ''}
          placeholder={START_CONTRACT_EDITOR_UI.LABEL_PLACEHOLDER}
          inputClassName="text-[12px]"
          onChange={label => onLabelChange(field.key, label)}
        />
        {showDefault && (
          <TextField
            id={`contract-${field.key}-default`}
            label={<span className="sr-only">Default value for {field.key}</span>}
            value={formatStartContractDefaultValue(field)}
            placeholder={START_CONTRACT_EDITOR_UI.DEFAULT_PLACEHOLDER}
            inputClassName={cn(
              'text-[12px]',
              isStructuredStartContractType(field.type) && 'font-mono'
            )}
            onChange={value => onDefaultChange(field.key, value)}
          />
        )}
      </div>
    </Card>
  );
}
