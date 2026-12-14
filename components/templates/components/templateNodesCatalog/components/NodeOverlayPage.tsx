'use client';
/**
 * The catalog's create/configure overlay page (`OverlayFormPage`, replacing
 * the old modal dialog): identity + the kind's full definition on a
 * full-screen page, boilerplate-seeded so a new node runs as-is (authors
 * remap inputs and tweak knobs instead of starting from a blank def). Owns
 * the form draft, the schema-driven contract query (`useNodeSchemaContract`),
 * the http secret-names chip query and the save — validation problems stay
 * in the form, next to the definition they point at. Mounted only while
 * open (see `TemplateNodesCatalogOverlay`), so the draft's baseline is the
 * form as first rendered.
 */
import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMutation } from '@/hooks/api/useMutation';
import { Plus } from 'lucide-react';
import { OverlayFormPage } from '@/components/shared/overlayForm/OverlayFormPage';
import type { OverlayFormNavItem } from '@/components/shared/overlayForm/types/overlayForm';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { NODE_KIND_DESCRIPTIONS, type NodeTemplateKind, boilerplateFor } from '@/components/templateEditor/boilerplate';
import { secretRefFields } from '@/components/templateEditor/configFieldLogic';
import { queryKeys } from '@/constants/queryKeys';
import { settingsQueryOptions } from '@/components/settings/queries';
import { isNodeKind } from '../../../constants';
import { useNodeSchemaContract } from '../../../hooks/useNodeSchemaContract';
import { NODE_FORM_SECTION_ID, NODE_OVERLAY_TITLE } from '../constants';
import { dirtyNodeFormSections } from '../utils/nodeFormDirty';
import type { NodeFormState, NodeRow } from '@/types/templates';
import { NodeFormFields } from './NodeFormFields';

/** A fresh create form: boilerplate definition + boilerplate description,
 *  so the node runs (and reads) as-is out of the box. */
const emptyForm = (): NodeFormState => ({
  name: '',
  description: NODE_KIND_DESCRIPTIONS.agent,
  kind: 'agent',
  config: boilerplateFor('agent'),
});

/** The draft seed for the opened node: the stored row on edit, boilerplate
 *  on create. The stored definition round-trips untouched (including the
 *  `_ts` companions the schema boxes authored with). */
const initialFormFor = (node: NodeRow | null): NodeFormState =>
  node
    ? {
        name: node.name,
        description: node.description ?? '',
        kind: isNodeKind(node.kind) ? node.kind : 'agent',
        config: structuredClone(node.config ?? {}),
      }
    : emptyForm();

export const NodeOverlayPage = ({
  node,
  onClose,
}: {
  /** the stored row being configured — null = a create */
  node: NodeRow | null;
  onClose: () => void;
}) => {
  const [baselineForm] = useState<NodeFormState>(() => initialFormFor(node));
  const [form, setForm] = useState<NodeFormState>(() => structuredClone(baselineForm));
  const [formError, setFormError] = useState<string | null>(null);
  const onPatch = useCallback((patch: Partial<NodeFormState>) => setForm(f => ({ ...f, ...patch })), []);

  // the contract rides the form's kind + current definition (the drawer's
  // draft pattern); the http kinds' {{secrets.NAME}} chips and the declarative
  // secret-refs options (task 15) need the configured secret names
  const contract = useNodeSchemaContract(form.kind, form.config);
  const needsSecretNames =
    form.kind === 'http' || (contract?.config?.fields ?? []).some(f => secretRefFields.has(f.key));
  const { data: settingsData } = useQuery({
    ...settingsQueryOptions(),
    enabled: needsSecretNames,
  });
  const secretNames = needsSecretNames ? (settingsData?.secrets ?? null) : null;

  const dirtySections = useMemo(() => dirtyNodeFormSections(baselineForm, form), [baselineForm, form]);
  const isDirty = dirtySections.length > 0;
  const navItems = useMemo<readonly OverlayFormNavItem[]>(
    () => [
      {
        id: NODE_FORM_SECTION_ID.IDENTITY,
        label: 'Identity',
        dirty: dirtySections.includes(NODE_FORM_SECTION_ID.IDENTITY),
      },
      {
        id: NODE_FORM_SECTION_ID.DEFINITION,
        label: 'Definition',
        dirty: dirtySections.includes(NODE_FORM_SECTION_ID.DEFINITION),
      },
    ],
    [dirtySections]
  );

  /** A kind switch on create re-seeds the definition — boilerplate per kind,
   *  never a mixed leftover of the previous kind's shape. The description
   *  follows too, unless the author already customized it. */
  const switchKind = useCallback((kind: NodeTemplateKind) => {
    setForm(f => ({
      ...f,
      kind,
      config: boilerplateFor(kind),
      description:
        !f.description || Object.values(NODE_KIND_DESCRIPTIONS).includes(f.description)
          ? NODE_KIND_DESCRIPTIONS[kind]
          : f.description,
    }));
  }, []);

  /** Create or save — the server re-validates the whole definition through
   *  the kind's zod schema; every field of it was editable here. */
  const saveMutation = useMutation<void, unknown>({
    method: () => (node ? 'PATCH' : 'POST'),
    url: () => (node ? `/api/node-templates/${node.id}` : '/api/node-templates'),
    body: () => ({
      name: form.name,
      description: form.description || null,
      kind: form.kind,
      config: form.config,
    }),
    invalidates: () => [queryKeys.nodeTemplates],
    onSuccess: onClose,
    onError: e => setFormError(e.message),
  });

  const save = () => {
    saveMutation.mutate(undefined as void);
  };

  return (
    <OverlayFormPage
      title={node ? NODE_OVERLAY_TITLE.EDIT : NODE_OVERLAY_TITLE.ADD}
      breadcrumb={
        <>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer underline-offset-2 transition-colors hover:text-foreground hover:underline"
          >
            Template nodes
          </button>
          <span aria-hidden="true"> / </span>
          <span>{node?.name ?? 'New node'}</span>
        </>
      }
      headerStatus={
        isDirty ? (
          <SoftPill variant="outline" filled={false} className="border-amber-500/50 text-amber-600 dark:text-amber-400">
            Unsaved changes
          </SoftPill>
        ) : undefined
      }
      navItems={navItems}
      submitLabel={node ? 'Save node' : 'Create node'}
      submitIcon={<Plus size={13} />}
      canSubmit={form.name.trim().length > 0}
      submitting={saveMutation.isPending}
      onClose={onClose}
      onSubmit={save}
    >
      <NodeFormFields
        form={form}
        formError={formError}
        hasId={node != null}
        onPatch={onPatch}
        onKindChange={switchKind}
        contract={contract}
        secretNames={secretNames}
      />
    </OverlayFormPage>
  );
};
