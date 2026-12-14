import 'server-only';

import { z } from 'zod';
import type { NodeRow } from '../../../../db/rows';
import type { AgentRunResult } from '../../../ports/agentPort';
import type { RecoveryResult } from '../../shared/types/recovery';
import { TemplateRenderer } from '../../shared/templateRenderer';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type RunOutcome } from '../../shared/types/runOutcome';
import { DeclarativeNode } from '../../shared/declarativeNode';
import { buildFlowContext } from '../../../context/flowVariables';
import { evalJsonata } from '@/lib/jsonata/eval';
import { HttpDefSchema, type HttpDef } from '../../schemas/declarativeSchemas';
import { allowlistResponseHeaders, capSerializedPayload } from '../../shared/payloadDigest';
import { secretStore } from '../../../secretStore';
import { resolveSecretContext } from '../agent/secretRefs';
import { HTTP_TIMEOUT_MS_DEFAULT } from '../../../constants/declarative';
import { settingsService } from '@/lib/settings/settingsService';
import { guardedRequest } from '../../../../net/ssrfGuard';
import { EVENT_KIND, RUN_STATUS } from '../../../constants/vocabulary';
import { EFFECTS_CONFIG_FIELD } from '../../../constants/effectsConfig';
import { HttpDefaultOutput, HttpFreeOutput, HttpRunInput } from './schema';
import { redactResponseBody } from './utils/redactResponseBody';
import { safeDigest } from './utils/safeDigest';

/**
 * The declarative outbound-HTTP node (§4.4): one runtime class per
 * `node_templates` row with kind='http'.
 *
 * `url` / `headers` / `body` render `{{vars}}` (flow context) and
 * `{{secrets.NAME}}` (settings store) at execution time — scoped to the
 * node's declared `secret_refs` (T20, the agent kind's resolver): an
 * undeclared ref (or a declared-but-unconfigured one) fails the run loudly
 * before any request is sent. Secret values never
 * persist into rows, inputs, or emitted events. Every hop goes through the
 * SSRF guard (scheme allowlist, hostname allowlist, pinned public IPs,
 * redirect re-validation). Output contract is fixed
 * `{status, ok, body, headers}`, shaped by the optional JSONata `response_map`.
 */
export class HttpTemplateNode extends DeclarativeNode<HttpDef> {
  readonly promptKeys = [] as const;
  readonly order = 1002;
  override readonly retryable = true;

  readonly inputSchema: z.ZodType<Record<string, unknown>>;
  /** the REAL response contract — `response_map` reshapes it to the free object */
  readonly outputSchema: z.ZodType<Record<string, unknown>>;

  /** no declared input contract — the input is the previous node's output */
  override readonly inheritsParentInput = true;

  override readonly configFields = [
    { key: 'url', label: 'URL', type: 'string' as const, help: '{{vars}} and {{secrets.NAME}} allowed' },
    {
      key: 'method',
      label: 'Method',
      type: 'select' as const,
      options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map(m => ({ value: m, label: m })),
    },
    { key: 'headers', label: 'Headers', type: 'json' as const, help: 'JSON object of header name to value' },
    {
      key: 'body',
      label: 'Body',
      type: 'text' as const,
      help: 'Sent as-is ({{...}} interpolated). Set the Content-Type header for JSON',
    },
    {
      key: 'secret_refs',
      label: 'Secret refs',
      type: 'multi' as const,
      help: "flow secrets this node's templates may interpolate as {{secrets.NAME}} in URL/headers/body; resolved at run start, never persisted (default: none — referencing an undeclared secret fails the run)",
    },
    { key: 'timeout_ms', label: 'Timeout (ms)', type: 'number' as const },
    {
      key: 'response_map',
      label: 'Response map',
      type: 'text' as const,
      help: 'Optional JSONata over {status, ok, body, headers}. Must yield an object stored as the node output',
    },
    EFFECTS_CONFIG_FIELD,
  ];

  declare readonly def: HttpDef;

  constructor(tmpl: { id: string; name: string; description: string | null; config: unknown }, instanceKey?: string) {
    super(tmpl, instanceKey, HttpDefSchema.parse(tmpl.config ?? {}), 'http');
    this.inputSchema = HttpRunInput;
    // the DEF-level (catalog) contract — a def-addressed fallback only; runs
    // compile their own from the effective merged config (T21, mirroring the
    // agent kind): an instance-added `response_map` must re-contract the run
    this.outputSchema = this.contractFor(this.def);
  }

  /**
   * The output contract for one effective config: a `response_map` reshapes
   * the fixed response contract — the mapped output must still be an object
   * (mapResponse enforces it at run time). Compiled per run from
   * `runConfig(config)`, never from the catalog def alone (T21).
   */
  private contractFor(cfg: HttpDef): z.ZodType<Record<string, unknown>> {
    return cfg.response_map?.trim() ? HttpFreeOutput : HttpDefaultOutput;
  }

  /** The default http contract — response_map may reshape it at run time. */
  override outputContract(): unknown {
    return {
      type: 'object',
      description: 'Default contract. Response_map may reshape it',
      properties: {
        status: { type: 'number' },
        ok: { type: 'boolean' },
        body: {},
        headers: { type: 'object' },
      },
    };
  }

  async run(ctx: FlowCtx, rawInput: Record<string, unknown>, config: Record<string, unknown>): Promise<RunOutcome> {
    const cfg = this.runConfig(config);
    // the RUN-scoped contract (T21): instance `response_map` overrides
    // re-contract validation + the terminal check end to end
    const contract = this.contractFor(cfg);
    await this.node(ctx);
    await this.markRunning(ctx, { ...rawInput, mapped: true });
    return this.executeStep(ctx, rawInput, cfg, contract);
  }

  /** Restart recovery: a completed run's response cannot be re-materialized —
   *  manual (the fixed recovery ABI), the retry re-runs the call. */
  async recover(_ctx: FlowCtx, _node: NodeRow, result: AgentRunResult, _note: string): Promise<RecoveryResult> {
    void _note;
    if (result.status !== RUN_STATUS.FINISHED) {
      return { kind: 'manual', reason: `the http run ended with ${result.status}` };
    }
    return {
      kind: 'manual',
      reason: "a completed http run's response cannot be re-materialized. Retry re-runs the call",
    };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private async executeStep(
    ctx: FlowCtx,
    rawInput: Record<string, unknown>,
    cfg: HttpDef,
    contract: z.ZodType<Record<string, unknown>>
  ): Promise<RunOutcome> {
    const node = await this.node(ctx);
    try {
      if (!cfg.url?.trim()) {
        throw new Error(`${this.label}: no URL configured. Set one in the template editor`);
      }
      // the inherited run input is template-addressable: {{input.<field>}}
      // refs the previous node's output (the node declares no input contract)
      const inherited = { ...(rawInput ?? {}) };
      delete inherited.prompt;
      delete inherited.model;
      const vars = { ...(await buildFlowContext(ctx)), input: inherited };
      // T20: scope {{secrets.NAME}} to the declared secret_refs only (the
      // agent kind's seam) — never the whole settings store. An undeclared
      // ref throws here/at render; a declared-but-unconfigured ref throws
      // at resolution. Both land in the catch below as a failed outcome,
      // before any request is sent.
      const secretResolution = await resolveSecretContext(cfg.secret_refs, this.label);
      const renderOpts = {
        label: this.label,
        resolveSecret: secretResolution.resolver,
      };
      const url = TemplateRenderer.renderUrl(cfg.url, vars, renderOpts);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(cfg.headers ?? {})) {
        const rendered = TemplateRenderer.render(typeof v === 'string' ? v : JSON.stringify(v), vars, renderOpts);
        if (/[\r\n]/.test(rendered)) {
          throw new Error(`${this.label}: header "${k}" value must not contain CR or LF`);
        }
        headers[k] = rendered;
      }
      const body = cfg.body == null ? null : TemplateRenderer.render(cfg.body, vars, renderOpts);

      const res = await guardedRequest({
        url,
        method: cfg.method,
        headers,
        body,
        timeoutMs: cfg.timeout_ms > 0 ? cfg.timeout_ms : HTTP_TIMEOUT_MS_DEFAULT,
        allowlist: await settingsService.httpAllowlist(),
      });

      // secret-echo closure (step 04, task 8): redact the RAW body BEFORE
      // parsing/deriving anything — the default output, the response_map
      // input, the artifact digest and the reply all carry the redacted text.
      const rawBody = await redactResponseBody(res.body, s => secretStore.redact(s));

      // parse the body: JSON when the content type says so, text otherwise
      const contentType = res.headers['content-type'] ?? '';
      let parsedBody: unknown = rawBody;
      if (contentType.includes('json')) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          // keep as text — but say so: a JSON-typed body that failed to parse
          // is a producer surprise worth a trail line
          await this.support.emit(
            ctx.flow.id,
            node.id,
            EVENT_KIND.LOG,
            `${this.label}: response body declared content-type "${contentType}" but was not valid JSON. Kept as text`,
            { contentType }
          );
        }
      }
      const defaultOutput = {
        status: res.status,
        ok: res.ok,
        body: capSerializedPayload(parsedBody),
        headers: allowlistResponseHeaders(res.headers),
      };
      const output = await this.mapResponse(cfg, defaultOutput);

      await this.support.emitLifecycle(
        ctx.flow.id,
        node.id,
        `${this.label}: ${cfg.method} ${res.status}${res.ok ? '' : ' (not ok)'}`,
        { url: await secretStore.redact(url) }
      );

      return await this.applyOutcome(ctx, await this.finish(ctx, rawInput, output, res, defaultOutput, contract), {
        outputSchema: contract,
      });
    } catch (e: unknown) {
      const msg = await this.renderErr(e instanceof Error ? e.message : String(e));
      return await this.applyOutcome(
        ctx,
        {
          status: 'failed',
          output: {},
          event: `${this.label} failed`,
          eventData: { error: msg },
          reply: msg,
        },
        { outputSchema: contract }
      );
    }
  }

  /**
   * The fixed output contract, reshaped by `response_map` (JSONata over the
   * default response object). A mapped output must itself be an object.
   */
  private async mapResponse(cfg: HttpDef, defaultOutput: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!cfg.response_map?.trim()) return defaultOutput;
    const r = await evalJsonata(cfg.response_map, defaultOutput);
    if (!r.ok) {
      throw new Error(`${this.label}: response_map failed. ${r.error}`);
    }
    if (!r.value || typeof r.value !== 'object' || Array.isArray(r.value)) {
      throw new Error(
        `${this.label}: response_map must yield an object for the node output (got ${r.value === undefined ? 'no match' : typeof r.value})`
      );
    }
    return r.value as Record<string, unknown>;
  }

  private async finish(
    ctx: FlowCtx,
    rawInput: Record<string, unknown>,
    output: Record<string, unknown>,
    res: { status: number; headers: Record<string, string> },
    defaultOutput: Record<string, unknown>,
    contract: z.ZodType<Record<string, unknown>>
  ): Promise<RunOutcome> {
    void ctx;
    void rawInput;
    const validated = contract.parse(output);
    const artifactBody = safeDigest(defaultOutput);
    // the central approval gate (NodeDefinition.applyOutcome) holds a
    // successful outcome when the flow's gate is on — the kind always returns
    // `done` for a valid response
    return {
      status: 'done',
      output: validated as Record<string, unknown>,
      artifact: { kind: 'json', content: JSON.stringify(artifactBody, null, 2) },
      event: `${this.label} responded ${res.status}`,
      eventData: { status: res.status },
      reply: '```json\n' + JSON.stringify(artifactBody, null, 2) + '\n```',
    };
  }

  private async renderErr(msg: string): Promise<string> {
    return secretStore.redact(msg);
  }
}

import { declarativeKindRegistry } from '../../declarativeRegistry';
import type { NodeDefinition } from '../../shared/nodeDefinition';

declarativeKindRegistry.register(
  'http',
  HttpDefSchema,
  (row, inst) => new HttpTemplateNode(row, inst) as NodeDefinition<unknown, Record<string, unknown>>
);
