'use client';
/**
 * The declarative `effects` block: one on/off switch per lifecycle verb. It is a
 * nested object (the split block's precedent), so a plain ConfigField row
 * can't express it — `DeclarativeConfigFields` dispatches this component by
 * key. Options come from the client-safe mirror of the engine's closed verb
 * union (`constants/effects.ts`); the def schema re-validates at save.
 *
 * The offered verbs narrow per kind (`EFFECT_CHANGE_REQUEST_KINDS`): a verb
 * whose required fact the kind can never establish is dead config that only
 * fails loudly at run time, so the form never offers it.
 */
import { Switch } from '../../../../../../ui/switch';
import { Field, FieldLabel } from '../../../../../../ui/field';
import type { ConfigFieldDef } from '../../../../../configFieldLogic';
import {
  EFFECT_CHANGE_REQUEST_KINDS,
  EFFECT_LIFECYCLE_SECTIONS,
  EFFECT_VERB,
  type EffectLifecycle,
} from '@/constants/effects';

type EffectsValue = Partial<Record<EffectLifecycle, string[]>>;

/** The lifecycle sections this kind may author — verbs needing a fact the
 *  kind cannot establish drop out, and an emptied section drops with them. */
const sectionsFor = (kind: string | null) =>
  EFFECT_LIFECYCLE_SECTIONS.map(section => ({
    ...section,
    verbs: section.verbs.filter(
      verb =>
        verb.value !== EFFECT_VERB.CREATE_CHANGE_REQUEST || EFFECT_CHANGE_REQUEST_KINDS.has(kind ?? '')
    ),
  })).filter(section => section.verbs.length > 0);

export function EffectsConfigFields({
  kind,
  value,
  onChange,
}: {
  /** the owning declarative kind — the per-verb fact requirement check */
  kind: string | null;
  /** kept for call-site symmetry — the field's own label/help are deliberately
   *  not rendered; the section label and verb label carry all the wording */
  field: ConfigFieldDef;
  value: unknown;
  onChange: (next: Record<string, unknown> | undefined) => void;
}) {
  const draft: EffectsValue =
    value && typeof value === 'object' && !Array.isArray(value) ? (value as EffectsValue) : {};

  const write = (lifecycle: EffectLifecycle, selected: string[] | undefined) => {
    const next: Record<string, unknown> = { ...draft };
    if (selected?.length) next[lifecycle] = selected;
    else delete next[lifecycle];
    onChange(Object.keys(next).length ? next : undefined);
  };

  return (
    <div className="grid gap-2.5">
      {sectionsFor(kind).map(section => {
        const selected = Array.isArray(draft[section.key]) ? (draft[section.key] ?? []) : [];
        return (
          <Field key={section.key}>
            <FieldLabel>{section.label}</FieldLabel>
            <div className="grid gap-1">
              {section.verbs.map(verb => (
                <label
                  key={verb.value}
                  className="flex items-center justify-between gap-3 rounded-md py-1.5 text-[12.5px] cursor-pointer hover:bg-muted/40"
                >
                  <span className="leading-tight">{verb.label}</span>
                  <Switch
                    size="sm"
                    checked={selected.includes(verb.value)}
                    onCheckedChange={checked =>
                      write(section.key, checked ? [...selected, verb.value] : selected.filter(v => v !== verb.value))
                    }
                  />
                </label>
              ))}
            </div>
          </Field>
        );
      })}
    </div>
  );
}
