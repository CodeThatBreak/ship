import type { RegistryVar, VarGroup } from './types';

/**
 * The registry variables → the single flat group the built-in bodies' "@"
 * popover offers instead of the flow-context groups (§3.7): flow-context
 * refs don't resolve in built-in bodies, so the popover must not offer
 * them. One group, no clusters — the registry is one flat namespace.
 */
export function registryVarGroup(vars: RegistryVar[]): VarGroup {
  return {
    id: 'registry',
    title: 'Prompt variables',
    fields: vars.map(v => ({
      name: v.label,
      description: v.description,
      insert: `{{${v.name}}}`,
    })),
  };
}

/** The unregistered-token reason (the underline's tooltip on built-in bodies). */
export const REGISTRY_VAR_PROBLEM = 'is not a prompt variable of this node';

/**
 * The built-in bodies' token lint (§3.5): every `{{token}}` in the body must
 * be one of the template's declared registry variables — flow-context refs
 * don't resolve there. Returns ref → problem ({} = clean), merged by
 * PromptEditor into the `invalidRefs` underline affordance (no second
 * mechanism). Declarative bodies don't call this — they lint through the
 * server linter against the flow-context universe.
 */
export function registryVarProblems(body: string, registryVars: RegistryVar[]): Record<string, string> {
  const allowed = new Set(registryVars.map(v => v.name));
  const problems: Record<string, string> = {};
  for (const m of body.matchAll(/\{\{([^{}]+)\}\}/g)) {
    const ref = m[1].trim();
    if (!allowed.has(ref)) problems[ref] = `{{${ref}}} ${REGISTRY_VAR_PROBLEM}`;
  }
  return problems;
}
