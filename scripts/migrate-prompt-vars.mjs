/**
 * One-time migration of stored prompt bodies for the prompt-var rename
 * (docs/engine-overhaul/prompt-mechanism.md §4): rewrites `{{old_name}}`
 * tokens to the canonical dotted names inside the four prompt-carrying
 * config keys (`prompt_body`, `prompt`, `fix_prompt_body`, `question`) on
 * the `nodes`, `node_templates` and `flow_templates_nodes` tables.
 *
 * Nothing else is touched — only string values under those four keys.
 * Flow-context refs (`{{task.summary}}`, `{{nodes.*}}`, `{{secrets.*}}`,
 * …) are already canonical and are left alone: the rewrite matches
 * dot-less tokens only, except the exact dotted tokens in
 * PROMPT_VAR_DOTTED_RENAMES.
 *
 * Usage:
 *   node scripts/migrate-prompt-vars.mjs          # dry-run — prints what WOULD change
 *   node scripts/migrate-prompt-vars.mjs --apply  # write the rewrites
 *
 * Target database: DATABASE_URL, defaulting to the demo DB (devflow). The
 * guard refuses any other database (AGENTS.md §1) — this is stricter than
 * the seed guard: the demo `devflow` database only, no override flag.
 * Idempotent: a second run finds no old tokens and rewrites nothing.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { DEFAULT_DEMO_URL, databaseNameFromUrl } from './lib/seed-db.mjs';

const APPLY = process.argv.includes('--apply');
const DB_NAME = 'devflow';

// keep in sync with lib/engine/prompts/utils/migratePromptVars.ts — EXCEPT
// `instructions`, which is context-dependent (see rewrite())
const PROMPT_VAR_RENAMES = {
  ticket: 'task.context',
  ticket_type: 'task.type',
  ticket_key: 'task.key',
  ticket_summary: 'task.summary',
  ticket_prd: 'task.context',
  dev_instructions: 'dev.message',
  guidance: 'dev.message',
  feedback: 'dev.message',
  context: 'plan.context',
  plan: 'plan.approved',
  checklist: 'plan.checklist',
  branch: 'run.branch',
  mode: 'run.mode',
  diff: 'mr.diff',
  comments: 'mr.comments',
  logs: 'ci.logs',
  pipelineId: 'ci.pipelineId',
  contract: 'engine.contract',
  setup_note: 'run.setupNote',
};

// Dotted renames — exact-token literal rewrites (the flat TOKEN_RE cannot
// match across the dot). task.prd was retired with the jira PRD split: the
// whole description now rides the fenced {{task.context}} block.
const PROMPT_VAR_DOTTED_RENAMES = {
  'task.prd': 'task.context',
};

/** Flat `{{name}}` token with optional inner whitespace — dot-less names only. */
const TOKEN_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/** Exact dotted token from PROMPT_VAR_DOTTED_RENAMES, e.g. `{{task.prd}}`. */
const dottedTokenPattern = name => new RegExp(`\\{\\{\\s*${name.replace(/\./g, '\\.')}\\s*\\}\\}`, 'g');

const PROMPT_CONFIG_KEYS = ['prompt_body', 'prompt', 'fix_prompt_body', 'question'];

/**
 * What a bare `{{instructions}}` token means in this text. On `build`
 * bodies it was the ENGINE-computed implementation directive; everywhere
 * else (review/resolve/plan bodies) it was the developer's extra focus.
 * A bare `{{instructions}}` in a declarative template row was never a
 * valid built-in var — the developer default is the least-wrong mapping.
 */
function instructionsRenameFor(row, kindField) {
  return row[kindField] === 'build' ? 'run.implementNote' : 'dev.message';
}

/**
 * Rewrite the old tokens in one text value. Returns the new text and the
 * per-token changes, or null when nothing changed (caller skips the write).
 */
function rewrite(text, instructionsTo) {
  const changes = [];
  let out = text.replace(TOKEN_RE, (token, name) => {
    const next = name === 'instructions' ? instructionsTo : PROMPT_VAR_RENAMES[name];
    if (!next) return token;
    if (!changes.includes(`${token} -> {{${next}}}`)) changes.push(`${token} -> {{${next}}}`);
    return `{{${next}}}`;
  });
  for (const [oldName, next] of Object.entries(PROMPT_VAR_DOTTED_RENAMES)) {
    out = out.replace(dottedTokenPattern(oldName), token => {
      if (!changes.includes(`${token} -> {{${next}}}`)) changes.push(`${token} -> {{${next}}}`);
      return `{{${next}}}`;
    });
  }
  return changes.length > 0 ? { out, changes } : null;
}

// ── guard: demo `devflow` database only (AGENTS.md §1) ──────────────────────
const url = (process.env.DATABASE_URL ?? DEFAULT_DEMO_URL).trim();
const databaseName = databaseNameFromUrl(url);
if (databaseName !== DB_NAME) {
  console.error(
    `Refusing to migrate database "${databaseName}".\n` +
      `The prompt-var migration targets the demo database (${DB_NAME}) only — ` +
      `point DATABASE_URL at it to run this script.`
  );
  process.exit(1);
}
console.log(`Migration target database: ${databaseName}${APPLY ? '' : ' (dry-run)'}`);
if (!APPLY) {
  console.log('Dry-run: nothing is written. Re-run with --apply to write the rewrites.');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

const TABLES = [
  // `build` rows (nodeKey/kind) decide what a bare {{instructions}} means
  { label: 'Node', model: prisma.node, kindField: 'nodeKey' },
  { label: 'NodeTemplate', model: prisma.nodeTemplate, kindField: 'kind' },
  { label: 'FlowTemplateNode', model: prisma.flowTemplateNode, kindField: 'nodeKey' },
];

const summary = { scanned: 0, rewritten: 0, perKey: {} };

for (const { label, model, kindField } of TABLES) {
  const rows = await model.findMany({ select: { id: true, config: true, [kindField]: true } });
  const updates = [];
  for (const row of rows) {
    summary.scanned += 1;
    const config = row.config;
    if (config === null || typeof config !== 'object' || Array.isArray(config)) continue;
    let nextConfig = null;
    const instructionsTo = instructionsRenameFor(row, kindField);
    for (const key of PROMPT_CONFIG_KEYS) {
      const value = config[key];
      if (typeof value !== 'string') continue;
      const result = rewrite(value, instructionsTo);
      if (!result) continue;
      nextConfig ??= { ...config };
      nextConfig[key] = result.out;
      summary.rewritten += 1;
      summary.perKey[key] = (summary.perKey[key] ?? 0) + 1;
      console.log(`${label} ${row.id} . ${key}: ${result.changes.join('; ')}`);
    }
    if (nextConfig) {
      updates.push(model.update({ where: { id: row.id }, data: { config: nextConfig } }));
    }
  }
  if (updates.length > 0) {
    if (APPLY) {
      // the per-table batch is DB work only — one transaction (AGENTS §3.1)
      await prisma.$transaction(updates);
    }
    console.log(`${label}: ${updates.length} row(s) ${APPLY ? 'rewritten' : 'would be rewritten'}`);
  } else {
    console.log(`${label}: no stored prompt bodies carry old tokens`);
  }
}

console.log(
  `\nSummary: ${summary.scanned} row(s) scanned, ${summary.rewritten} value(s) ` +
    `${APPLY ? 'rewritten' : 'would be rewritten'} ` +
    `(${
      Object.entries(summary.perKey)
        .map(([key, count]) => `${key}: ${count}`)
        .join(', ') || 'none'
    }).`
);

await prisma.$disconnect();
