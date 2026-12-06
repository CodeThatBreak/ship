/**
 * A JSON-Schema object → its object rows (the contract tables and the
 * trigger-payload vocabulary). Non-object schemas list nothing.
 */
export function schemaRows(schema: unknown): { name: string; type: string; required: boolean; description?: string }[] {
  if (!schema || typeof schema !== 'object') return [];
  const s = schema as Record<string, unknown>;
  if (s.type !== 'object' || !s.properties) return [];
  const required = Array.isArray(s.required) ? s.required.filter((r): r is string => typeof r === 'string') : [];
  return Object.entries(s.properties as Record<string, unknown>).map(([name, prop]) => {
    const p = prop as { type?: string | string[]; enum?: unknown[]; description?: unknown };
    return {
      name,
      type: Array.isArray(p.type) ? p.type.join('|') : (p.type ?? (p.enum ? 'enum' : 'any')),
      required: required.includes(name),
      description: typeof p.description === 'string' ? p.description : undefined,
    };
  });
}
