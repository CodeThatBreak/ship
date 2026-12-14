import 'server-only';

import { z } from 'zod';
import { nodeRegistry } from '@/lib/engine/nodes/registry';
import '@/lib/engine/nodes/declarativeBootstrap';
import { isNodeDefinition } from '@/lib/engine/nodes/shared/nodeDefinitionGuard';
import { templateStore } from '@/lib/engine/templates/templateStore';
import { prompts } from '@/lib/engine/prompts/promptLibrary';
import { instantiateDeclarative, type DeclarativeRow } from '@/lib/engine/nodes/declarative';
import {
  InvalidStartContractError,
  parseStartContract,
  startContractJsonSchema,
} from '@/modules/startContract/utils';

export const contractParamsSchema = z.object({
  def: z.string().optional(),
  kind: z.string().optional(),
  name: z.string().optional(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type ContractParams = z.infer<typeof contractParamsSchema>;

const promptSections = (keys: readonly string[]) =>
  keys
    .map(key => {
      const parts = prompts.templateParts(key);
      return parts ? { key, ...parts } : null;
    })
    .filter((s): s is NonNullable<typeof s> => s != null);

export class ContractService {
  async resolve(params: ContractParams): Promise<Response> {
    const defKey = params.def ?? '';
    const kindParam = params.kind ?? '';
    if (!defKey && !kindParam) {
      return Response.json({ error: 'def or kind required' }, { status: 400 });
    }

    const instanceConfig =
      params.config && typeof params.config === 'object' && !Array.isArray(params.config) ? params.config : null;

    if (!kindParam) {
      let builtin = nodeRegistry.maybe(defKey);
      if (!builtin) {
        const row = await templateStore.nodeTemplate(defKey);
        builtin = row?.isBuiltin ? nodeRegistry.maybe(row.key) : undefined;
      }
      if (builtin) {
        // a malformed declared contract (T28) resolves as no contract here —
        // the configurator's linter surfaces it, and the start node's run
        // gate fails loudly; this metadata read must not 500
        let startFields: ReturnType<typeof parseStartContract> = [];
        if (builtin.key === 'start') {
          try {
            startFields = parseStartContract(instanceConfig);
          } catch (e: unknown) {
            if (!(e instanceof InvalidStartContractError)) throw e;
          }
        }
        if (startFields.length) {
          const schema = startContractJsonSchema(startFields);
          return Response.json({
            key: builtin.key,
            label: builtin.label,
            kind: 'builtin',
            input: schema,
            output: schema,
            capabilities: builtin.capabilities,
            prompt: promptSections(builtin.promptSections),
            config: {
              fields: builtin.configFields,
              defaults: builtin.defaultConfig(),
              schema: z.toJSONSchema(builtin.configSchema),
            },
          });
        }
        return Response.json({
          key: builtin.key,
          label: builtin.label,
          kind: 'builtin',
          input: z.toJSONSchema(builtin.inputSchema),
          output: z.toJSONSchema(builtin.outputSchema),
          capabilities: builtin.capabilities,
          prompt: promptSections(builtin.promptSections),
          config: {
            fields: builtin.configFields,
            defaults: builtin.defaultConfig(),
            schema: z.toJSONSchema(builtin.configSchema),
          },
        });
      }
    }

    let row: DeclarativeRow;
    let catalogKey: string | undefined;
    if (kindParam) {
      row = {
        id: defKey || 'draft',
        name: params.name ?? kindParam,
        description: null,
        kind: kindParam,
        config: instanceConfig ?? {},
      };
    } else {
      const nt =
        (await templateStore.nodeTemplate(defKey)) ??
        (await templateStore.listNodeTemplates()).find(r => !r.isBuiltin && r.key === defKey);
      if (!nt) return Response.json({ error: 'unknown node type' }, { status: 404 });
      row = {
        id: nt.id,
        name: nt.name,
        description: nt.description,
        kind: nt.kind,
        config: nt.config,
      };
      catalogKey = nt.key;
    }
    const inst = (() => {
      try {
        return instantiateDeclarative(row);
      } catch (e) {
        return e instanceof Error ? e.message : String(e);
      }
    })();
    if (!isNodeDefinition(inst)) {
      return Response.json(
        {
          error: typeof inst === 'string' ? `invalid node definition: ${inst}` : 'unknown node type',
        },
        { status: typeof inst === 'string' ? 400 : 404 }
      );
    }
    const overrides = instanceConfig ?? {};
    const baseConfig =
      row.config && typeof row.config === 'object' && !Array.isArray(row.config)
        ? (row.config as Record<string, unknown>)
        : {};
    const mergedDef = { ...baseConfig, ...overrides };
    // the def's prompt sections — the verify kind's verification template
    // rides here so the drawer's Verification tab can prefill the brief and
    // list its registry variables (the other declarative kinds are
    // free-standing prompts and declare no sections)
    const defPromptSections = promptSections(inst.promptSections);
    return Response.json({
      key: row.id,
      catalogKey,
      label: row.name,
      kind: row.kind,
      input: z.toJSONSchema(inst.inputSchema),
      output: inst.outputContract(mergedDef),
      choices: inst.choices(mergedDef) ?? undefined,
      capabilities: inst.capabilities,
      ...(defPromptSections.length ? { prompt: defPromptSections } : {}),
      config: {
        fields: inst.configFields,
        defaults: mergedDef,
        schema: z.toJSONSchema(inst.configSchema),
      },
    });
  }
}

/** Shared node-contract service (stateless — decision Q9, plain module const). */
export const contractService = new ContractService();
