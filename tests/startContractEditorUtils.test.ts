import { describe, expect, it } from 'vitest';
import { FORM_FIELD_TYPES } from '@/constants/formFieldTypes';
import {
  formatStartContractDefaultValue,
  isStructuredStartContractType,
  parseStartContractDefaultValue,
  parseStartContractSource,
} from '@/components/templateEditor/components/configurator/components/contract/utils/startContract';
import type { StartContractField } from '@/modules/startContract/types';

describe('start contract editor utils', () => {
  it('parses empty authoring text as an empty contract', () => {
    expect(parseStartContractSource('  \n ')).toEqual({ inputs: [] });
  });

  it('parses TS-lite authoring text and preserves syntax errors', () => {
    expect(parseStartContractSource('repo: string\npriority?: number')).toEqual({
      inputs: [
        { key: 'repo', type: 'string', required: true },
        { key: 'priority', type: 'number', required: false },
      ],
    });
    expect(parseStartContractSource('{ repo: string').error).toMatch(/unclosed/);
  });

  it('converts authored defaults to their runtime value types', () => {
    expect(parseStartContractDefaultValue('', FORM_FIELD_TYPES.STRING)).toBeUndefined();
    expect(parseStartContractDefaultValue('42', FORM_FIELD_TYPES.NUMBER)).toBe(42);
    expect(parseStartContractDefaultValue('not-a-number', FORM_FIELD_TYPES.NUMBER)).toBe('not-a-number');
    expect(parseStartContractDefaultValue('{"enabled":true}', FORM_FIELD_TYPES.OBJECT)).toEqual({ enabled: true });
    expect(parseStartContractDefaultValue('["api"]', FORM_FIELD_TYPES.ARRAY)).toEqual(['api']);
    expect(parseStartContractDefaultValue('not-json', FORM_FIELD_TYPES.OBJECT)).toBe('not-json');
    expect(parseStartContractDefaultValue('high', FORM_FIELD_TYPES.STRING)).toBe('high');
  });

  it('formats runtime defaults for authoring inputs', () => {
    const field = (value: unknown): StartContractField => ({
      key: 'value',
      type: FORM_FIELD_TYPES.OBJECT,
      required: false,
      default: value,
    });

    expect(formatStartContractDefaultValue(field(undefined))).toBe('');
    expect(formatStartContractDefaultValue(field(null))).toBe('');
    expect(formatStartContractDefaultValue(field(''))).toBe('');
    expect(formatStartContractDefaultValue(field('high'))).toBe('high');
    expect(formatStartContractDefaultValue(field(0))).toBe('0');
    expect(formatStartContractDefaultValue(field(false))).toBe('false');
    expect(formatStartContractDefaultValue(field({ enabled: true }))).toBe('{"enabled":true}');
  });

  it('identifies defaults that require JSON formatting', () => {
    expect(isStructuredStartContractType(FORM_FIELD_TYPES.OBJECT)).toBe(true);
    expect(isStructuredStartContractType(FORM_FIELD_TYPES.ARRAY)).toBe(true);
    expect(isStructuredStartContractType(FORM_FIELD_TYPES.STRING)).toBe(false);
  });
});
