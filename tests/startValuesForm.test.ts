import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { StartValuesForm } from '@/components/tasks/buildModal/components/StartValuesForm';
import { prefillStartContractValues } from '@/modules/startContract/utils';
import type { StartContractField } from '@/modules/startContract/types';

const fields: StartContractField[] = [
  { key: 'hello', label: 'Hello', type: 'string', required: true, default: 'hello there' },
  { key: 'count', label: 'Count', type: 'number', required: false, default: 0 },
  { key: 'enabled', label: 'Enabled', type: 'boolean', required: false, default: false },
];

describe('StartValuesForm', () => {
  it('renders accessible contract inputs with authored defaults', () => {
    const html = renderToStaticMarkup(
      createElement(StartValuesForm, {
        fields,
        values: prefillStartContractValues(fields),
        onChange: () => undefined,
      })
    );

    expect(html).toContain('Start values');
    expect(html).toContain('aria-label="Hello"');
    expect(html).toContain('value="hello there"');
    expect(html).toContain('aria-label="Count"');
    expect(html).toContain('value="0"');
    expect(html).toContain('aria-label="Enabled"');
    expect(html).toContain('aria-checked="false"');
  });
});
