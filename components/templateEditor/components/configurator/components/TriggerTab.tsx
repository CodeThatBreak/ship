"use client";
/**
 * The node configurator's Trigger tab: the start mode, the approval gate
 * (every kind — ApprovalGateField), the debounced quiet period, the auto
 * trigger's wait-for event (grouped picker), and the type-dependent extras —
 * the webhook request example and the timer delay.
 */
import { Input } from '../../../../ui/input';
import { Field, FieldDescription, FieldLabel } from '../../../../ui/field';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '../../../../ui/select';
import { TRIGGER_TYPES, WAIT_FOR_GROUPS, WAIT_FOR_SOURCES } from '../../../constants';
import type { EditorNode } from '../../../types';
import { ApprovalGateField } from './ApprovalGateField';
import { SelectOption } from '@/components/shared/SelectOption';
import { WebhookRequestExample } from './WebhookRequestExample';
import {
  contractFieldsOf,
  withContextFields,
} from './contract/utils/startContract';
import { startModeChange } from './startModeChange';

export function TriggerTab({
  node,
  onChange,
}: {
  node: EditorNode;
  onChange: (p: Partial<EditorNode>) => void;
}) {
  const t = node.trigger;
  const source = WAIT_FOR_SOURCES.find((w) => w.value === t.wait_for);
  const contractFields = contractFieldsOf(node.config);
  return (
    <div className="grid gap-5">
      <Field>
        <FieldLabel htmlFor="node-trigger-type">Start this node</FieldLabel>
        <Select
          value={t.type}
          onValueChange={(v) => {
            const next = v ?? t.type;
            if (next === t.type) return;
            const patch = startModeChange(t, next, contractFields);
            onChange({
              trigger: patch.trigger,
              ...(patch.contract
                ? {
                    config: {
                      ...(node.config ?? {}),
                      contract: patch.contract,
                    },
                  }
                : {}),
            });
          }}
        >
          <SelectTrigger id="node-trigger-type" className="w-full rounded-lg border-border bg-card">
            <SelectValue>{TRIGGER_TYPES[t.type]?.label ?? t.type}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TRIGGER_TYPES).map(([v, opt]) => (
              <SelectItem key={v} value={v}>
                <SelectOption label={opt.label} description={opt.description} />
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <ApprovalGateField
        approval={t.wait_for_approval === true}
        disabled={t.type === "debounced"}
        onChange={(next) => onChange({ trigger: { ...t, wait_for_approval: next } })}
      />
      {t.type === "debounced" && (
        <Field>
          <FieldLabel htmlFor="node-trigger-quiet-period">
            Wait for inactivity (minutes)
          </FieldLabel>
          <Input
            id="node-trigger-quiet-period"
            type="number"
            min={0}
            value={t.minutes ?? 10}
            onChange={(e) =>
              onChange({
                trigger: { ...t, minutes: Number(e.target.value) || 0 },
              })
            }
          />
        </Field>
      )}
      {/* wait-for events only make sense for an auto trigger — the other
          types decide their own start (user click / quiet period); the
          approval gate is independent of the start mode */}
      {t.type === "auto" && (
        <Field>
          <FieldLabel htmlFor="node-trigger-wait-for">
            Resume when
          </FieldLabel>
          <Select
            value={t.wait_for ?? null}
            onValueChange={(v) => {
              const waitFor = (v as string) || undefined;
              const nextContract = withContextFields(contractFields, waitFor);
              const contractPatch =
                JSON.stringify(nextContract) === JSON.stringify(contractFields)
                  ? {}
                  : {
                      config: {
                        ...(node.config ?? {}),
                        contract: nextContract,
                      },
                    };
              onChange({
                trigger: { ...t, wait_for: waitFor },
                ...contractPatch,
              });
            }}
          >
            <SelectTrigger id="node-trigger-wait-for" className="w-full rounded-lg border-border bg-card">
              <SelectValue placeholder="Starts when node is reached">
                {source?.label ?? t.wait_for ?? undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {WAIT_FOR_GROUPS.map((g) => (
                <SelectGroup key={g.label}>
                  <SelectLabel>{g.label}</SelectLabel>
                  {g.sources.map((w) => (
                    <SelectItem key={w.value} value={w.value}>
                      <SelectOption
                        label={w.label}
                        description={w.description}
                      />
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {t.wait_for === "webhook" && (
        <WebhookRequestExample fields={contractFields} />
      )}
      {t.wait_for === "timer" && (
        <Field>
          <FieldLabel htmlFor="node-trigger-timer">
            Delay (minutes)
          </FieldLabel>
          <Input
            id="node-trigger-timer"
            type="number"
            min={0}
            value={t.minutes ?? 1}
            onChange={(e) =>
              onChange({
                trigger: { ...t, minutes: Number(e.target.value) || 0 },
              })
            }
          />
          <FieldDescription>
            Starts automatically after this delay.
          </FieldDescription>
        </Field>
      )}
    </div>
  );
}
