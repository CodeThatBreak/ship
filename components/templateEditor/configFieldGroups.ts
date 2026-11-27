import {
  CONFIG_FIELD_GROUP,
  CONFIG_FIELD_GROUP_DEFINITIONS,
  CONFIG_FIELD_GROUP_LABELS,
  type ConfigFieldGroupId,
} from "./constants/configFieldGroups";

export interface ConfigFieldGroup<T> {
  id: ConfigFieldGroupId;
  title: string;
  fields: T[];
}

/**
 * Group visible contract fields without dropping unknown or newly added keys.
 * Definition order controls group and field order; unmatched fields retain
 * their contract order in a final fallback section.
 */
export function groupConfigFields<T extends { key: string }>(
  kind: string,
  fields: readonly T[],
): ConfigFieldGroup<T>[] {
  const definitions = CONFIG_FIELD_GROUP_DEFINITIONS[kind] ?? [];
  const assigned = new Set<string>();
  const groups: ConfigFieldGroup<T>[] = [];

  for (const definition of definitions) {
    const groupedFields: T[] = [];
    for (const key of definition.keys) {
      const field = fields.find((candidate) => candidate.key === key);
      if (!field || assigned.has(field.key)) continue;
      assigned.add(field.key);
      groupedFields.push(field);
    }
    if (groupedFields.length === 0) continue;
    groups.push({
      id: definition.id,
      title: CONFIG_FIELD_GROUP_LABELS[definition.id],
      fields: groupedFields,
    });
  }

  const remainingFields = fields.filter((field) => !assigned.has(field.key));
  if (remainingFields.length > 0) {
    groups.push({
      id: CONFIG_FIELD_GROUP.ADDITIONAL,
      title: CONFIG_FIELD_GROUP_LABELS[CONFIG_FIELD_GROUP.ADDITIONAL],
      fields: remainingFields,
    });
  }

  return groups;
}
