import type { ComponentType } from 'react';
import { PlainFieldRenderer } from '../components/renderers/PlainFieldRenderer';
import type { ConfigFieldProps } from '../types/configFieldProps';

/** The fallback renderer for a field type the registry doesn't know. */
export const FALLBACK_FIELD_RENDERER: ComponentType<ConfigFieldProps> = PlainFieldRenderer;
