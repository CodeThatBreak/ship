import "server-only";

import { DEFAULT_PROMPT_TEMPLATES, type PromptBlock, type PromptTemplate } from "../promptDefaults";
import { PROMPT_VARS, type PromptVarName, type PromptVars } from "../vars/promptVars";
import { PromptVarError } from "../vars/promptVarError";
import { toPromptVarInfo, type PromptVarInfo } from "../vars/promptVarDef";
import type { PromptAssembly, RenderedBlock } from "./types/promptLibrary";

/**
 * The library of prompt templates: the three-part defaults
 * (`prompt-defaults.ts`) plus `{{var}}` rendering and one assembly path used
 * by both the run-time nodes and the prompt modal's preview. Custom prompt
 * bodies are a per-node config knob (`prompt_body`).
 *
 * Variables are the canonical registry names (`vars/promptVars.ts`); the old
 * ctx/extra split is collapsed — a call site passes one `PromptVars` object.
 *
 * Strict rendering (prompt-mechanism.md §3.5): engine-authored text (the
 * internal blocks and the template's default `userTemplate` render) resolves
 * only registered names — an unregistered token or a missing *required* var
 * throws the typed `PromptVarError` instead of silently rendering empty.
 * User-supplied bodies (`opts.body`) render registered refs in place, but an
 * unregistered token there is user text: it is left verbatim and reported as
 * a warning on the assembly (never emptied, never deleted).
 *
 * D2 re-attach (§3.4/§10-D2): a custom body that drops the `{{dev.message}}`
 * slot gets the developer's typed guidance re-attached as an ordinary `data`
 * block, so the message reaches the model on the body-override path too.
 *
 * Class files are pure (classFilePurity arch test): the shared instance is
 * pinned in `prompts/promptLibrary.ts`, the assembly types live in
 * `types/promptLibrary.ts` and `sectionsOf` in `utils/sectionsOf.ts`.
 */
export class PromptLibrary {
  /** `{{var}}` tokens — dotted registry names included. */
  private static readonly TOKEN = /\{\{([\w.]+)\}\}/g;

  /** Return the template for a node key — the hardcoded default only. */
  getTemplate(nodeKey: string): PromptTemplate {
    return DEFAULT_PROMPT_TEMPLATES[nodeKey];
  }

  /**
   * Normalization applied to every rendered block: trim + collapse multi-blank
   * runs (run data like diffs/comments can produce them). Applied on BOTH the
   * preview and the run path, so the modal's `final` and run() stay
   * byte-identical by construction — per-node `.split("\n").filter(Boolean)`
   * collapses are what I7 was found by and are gone (see node defs).
   * Public static: shared helpers outside this file normalize against the
   * exact same bytes (e.g. appended run blocks).
   */
  static normalizeBlock(text: string): string {
    return text.trim().replace(/\n{3,}/g, "\n\n");
  }

  /**
   * Render ENGINE-authored text strictly: every token must be a registered
   * name (unknown → `PromptVarError` — the arch test pins template text
   * clean, this is the defense-in-depth at render time) and a `required`
   * var must carry a non-empty value.
   */
  private renderStrict(template: string, vars: PromptVars, nodeKey: string): string {
    const values = vars as Record<string, string | undefined>;
    return template.replace(PromptLibrary.TOKEN, (token: string, name: string) => {
      const def = PROMPT_VARS[name as PromptVarName];
      if (!def) throw PromptVarError.unknownToken(name, nodeKey);
      const value = values[name] ?? "";
      if (def.required && !value.trim()) throw PromptVarError.requiredMissing(name, nodeKey);
      return value;
    });
  }

  /**
   * Render a USER-supplied body: registered refs resolve in place (the
   * `@`-popover promise — refs resolve at run time), but an unregistered
   * token is the user's own text: it stays verbatim and collects a warning
   * on the assembly (§3.5) — never silently emptied, never deleted.
   * Required vars still fail loudly wherever they are referenced.
   */
  private renderUserBody(body: string, vars: PromptVars, warnings: string[], nodeKey: string): string {
    const values = vars as Record<string, string | undefined>;
    return body.replace(PromptLibrary.TOKEN, (token: string, name: string) => {
      const def = PROMPT_VARS[name as PromptVarName];
      if (!def) {
        const warning = `unknown prompt variable {{${name}}} in the prompt body`;
        if (!warnings.includes(warning)) warnings.push(warning);
        return token;
      }
      const value = values[name] ?? "";
      if (def.required && !value.trim()) throw PromptVarError.requiredMissing(name, nodeKey);
      return value;
    });
  }

  /**
   * The engine-authored internal blocks for a node key, rendered. Order and
   * content are the template's own (rules / output contract / run data) —
   * never user-mutable, so custom bodies can't lose the contracts the code
   * parses. Returns [] for body-only templates.
   */
  private internalBlocks(nodeKey: string, vars: PromptVars): RenderedBlock[] {
    const def = DEFAULT_PROMPT_TEMPLATES[nodeKey];
    if (!def) return [];
    return def.internalBlocks.map((b) => ({
      kind: b.kind,
      text: PromptLibrary.normalizeBlock(this.renderStrict(b.text, vars, nodeKey)),
    }));
  }

  /**
   * Assemble the full prompt for a node run — the single source of truth for
   * what the model receives. `body` overrides the template's user body (the
   * modal's edited text or the `prompt_body` config knob).
   *
   * D2 re-attach (prompt-mechanism.md §3.4 + §10-D2): on the body-override
   * path (Path 2 — the `prompt_body` knob / a custom first-turn body), when
   * the template's DEFAULT body carries the `{{dev.message}}` slot, the run
   * provides a non-empty dev message, and the custom body does not contain
   * the literal token, the developer's guidance is re-attached as one extra
   * `data` block — visible in the preview, never silent. Path 1 (the
   * verbatim `resolve(…, override)` full-prompt path) is untouched: there
   * the message IS the body, so re-attaching would duplicate it.
   */
  assemblePrompt(
    nodeKey: string,
    vars: PromptVars,
    opts?: { body?: string | null },
  ): PromptAssembly {
    const tpl = this.getTemplate(nodeKey);
    const warnings: string[] = [];
    // I7: the body gets the same normalization as the internal blocks — an
    // empty rendered var would otherwise leave multi-blank runs in the
    // recorded run prompt. Applied to BOTH paths (user body knob and default
    // render) so the modal's final and run() match by construction.
    const customBody = opts?.body != null && opts.body.trim() ? opts.body : null;
    const body = PromptLibrary.normalizeBlock(
      customBody != null
        ? this.renderUserBody(customBody, vars, warnings, nodeKey)
        : this.renderStrict(tpl.userTemplate, vars, nodeKey),
    );
    let blocks = this.internalBlocks(nodeKey, vars).filter((b) => b.text);
    const devMessage = vars["dev.message"] ?? "";
    if (
      customBody != null &&
      tpl.userTemplate.includes("{{dev.message}}") &&
      devMessage.trim() &&
      !customBody.includes("{{dev.message}}")
    ) {
      // D2 re-attach — an ordinary rendered `data` block, so the preview
      // shows it and byte-parity holds by construction (§10-D2).
      blocks = [
        ...blocks,
        { kind: "data" as const, text: PromptLibrary.normalizeBlock(devMessage) },
      ];
    }
    return {
      body,
      blocks,
      warnings,
      final: [body, ...blocks.map((b) => b.text)].filter(Boolean).join("\n\n"),
    };
  }

  /**
   * Resolve the prompt for a node run.
   *
   * @param nodeKey  e.g. "plan", "build", "pipeline_fix", "review", "resolve"
   * @param vars     the run's variables, keyed by canonical registry name
   * @param override verbatim prompt that bypasses the template entirely
   */
  resolve(
    nodeKey: string,
    vars: PromptVars,
    override?: string | null,
  ): string {
    if (override) {
      return override.trim();
    }
    return this.assemblePrompt(nodeKey, vars).final;
  }

  /** Validate that a node key is known. */
  isValidNodeKey(key: string): boolean {
    return key in DEFAULT_PROMPT_TEMPLATES;
  }

  /**
   * A template's parts for the editors (the template node config's Prompt
   * tab, the prompt modal): the body, the engine's locked rules and the
   * locked output contract — UNRENDERED, `{{vars}}` intact, so editors
   * show placeholders rather than one run's values. `variableDefs` carries
   * the registry metadata the popover and the Variables section render
   * (§3.7); `dataBlocks` are the unrendered run-data blocks, so the editor
   * shows the full assembled prompt shape.
   */
  templateParts(nodeKey: string): {
    label: string;
    description: string;
    variables: PromptVarName[];
    variableDefs: PromptVarInfo[];
    body: string;
    engineRules: string;
    outputContract: string;
    dataBlocks: string[];
  } | null {
    const tpl = DEFAULT_PROMPT_TEMPLATES[nodeKey];
    if (!tpl) return null;
    const text = (kind: PromptBlock["kind"]) =>
      tpl.internalBlocks.filter((b) => b.kind === kind).map((b) => b.text).join("\n\n");
    return {
      label: tpl.label,
      description: tpl.description,
      variables: tpl.variables,
      variableDefs: tpl.variables.map((name) => toPromptVarInfo(PROMPT_VARS[name])),
      body: tpl.userTemplate,
      engineRules: text("rules"),
      outputContract: text("contract"),
      dataBlocks: tpl.internalBlocks.filter((b) => b.kind === "data").map((b) => b.text),
    };
  }
}
