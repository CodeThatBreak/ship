/**
 * Build a throwaway FAKE-DATA database for screenshots/demo recordings.
 *
 * Creates (drops + recreates) the `devflow_screenshot` database, migrates it,
 * and seeds the demo fixtures — so marketing docs never expose real repos,
 * real Jira data, or real MRs from the development/production database.
 *
 * Usage:
 *   node scripts/seed-screenshot-db.mjs          # rebuild devflow_screenshot + seed demo data
 *   node scripts/seed-screenshot-db.mjs --reset  # just drop the database
 *
 * Then run the app against it (use a port other than the real dev server):
 *   DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_screenshot PORT=3100 npm run dev
 *
 * Plain Node — no TS compile step, no lib/ imports (lib/ is server-only).
 * The seed guard allowlists this database name in scripts/lib/seed-db.mjs;
 * `devflow_prod` remains refused unconditionally.
 */
import { Client } from 'pg';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SCREENSHOT_DB_NAME = 'devflow_screenshot';
const ADMIN_URL = 'postgresql://devflow:devflow@localhost:5432/postgres';
const RESET = process.argv.includes('--reset');
const REPO_ROOT = path.resolve(new URL('..', import.meta.url).pathname);

// ── at-rest sealing (mirrors lib/db/atRestCipher.ts + lib/config.ts) ─────────
// The fake Cursor key is sealed with the SAME key derivation the app uses, so
// Settings → Integrations → Harness reports "connected" and the flow screen
// never shows the "No agent harness connected" advisory in screenshots.

const SEALED_PREFIX = 'dfsec1:';

/** DEVFLOW_SECRETS_KEY from the environment, falling back to the repo `.env`. */
function secretsKeyFromEnv() {
  const fromEnv = (process.env.DEVFLOW_SECRETS_KEY ?? '').trim();
  if (fromEnv) return fromEnv;
  const envFile = fs.readFileSync(path.join(REPO_ROOT, '.env'), 'utf8');
  const line = envFile.split('\n').find(l => /^DEVFLOW_SECRETS_KEY=/.test(l.trim()));
  return line
    ? line
        .slice(line.indexOf('=') + 1)
        .trim()
        .replace(/^["']|["']$/g, '')
    : '';
}

function masterKeyBytes(dbUrl) {
  const fromEnv = secretsKeyFromEnv();
  if (fromEnv) {
    const decoded = Buffer.from(fromEnv, 'base64url');
    if (decoded.length === 32) return decoded;
    throw new Error('DEVFLOW_SECRETS_KEY must decode to exactly 32 bytes (base64url)');
  }
  // dev derivation (non-production) — mirrors SecretsConfig.masterKeyBytes()
  return crypto.scryptSync(`devflow-dev:${dbUrl}`, 'devflow-at-rest', 32);
}

function seal(plaintext, dbUrl) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKeyBytes(dbUrl), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${SEALED_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

const FAKE_CURSOR_KEY = 'sk-demo-not-a-real-key';
const SETTINGS_CURSOR_API_KEY = 'cursor.api_key';

/** Admin (maintenance) client — connects to the `postgres` database. */
function adminClient() {
  return new Client({ connectionString: ADMIN_URL });
}

async function dropDatabase() {
  const admin = adminClient();
  await admin.connect();
  try {
    // terminate live connections so the drop cannot fail on an open app session
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [SCREENSHOT_DB_NAME]
    );
    await admin.query(`DROP DATABASE IF EXISTS ${SCREENSHOT_DB_NAME}`);
    console.log(`dropped database ${SCREENSHOT_DB_NAME}`);
  } finally {
    await admin.end();
  }
}

async function createDatabase() {
  const admin = adminClient();
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${SCREENSHOT_DB_NAME}`);
    console.log(`created database ${SCREENSHOT_DB_NAME}`);
  } finally {
    await admin.end();
  }
}

/** Run a repo script as a child process with DATABASE_URL pointed at the screenshot DB. */
function runScript(script) {
  const url = `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`;
  const result = spawnSync('node', [path.join('scripts', script)], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
  if (result.status !== 0) {
    throw new Error(`${script} failed with exit code ${result.status}`);
  }
}

/** Insert one fake repo so the demo flow binds a fake cloud URL (no real data). */
async function seedFakeRepo() {
  const prisma = new (await import('@prisma/client')).PrismaClient({
    adapter: new (await import('@prisma/adapter-pg')).PrismaPg({
      connectionString: `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`,
    }),
  });
  try {
    const existing = await prisma.repo.findFirst();
    if (existing) return;
    const ts = new Date();
    await prisma.repo.create({
      data: {
        id: `repo_${SCREENSHOT_DB_NAME.slice(0, 8)}_demo`,
        name: 'acme/webapp',
        cloudUrl: 'https://gitlab.example.com/acme/webapp',
        defaultBranch: 'main',
        createdAt: ts,
        updatedAt: ts,
      },
    });
    console.log('seeded fake repo acme/webapp (gitlab.example.com)');
  } finally {
    await prisma.$disconnect();
  }
}

/** Seed a fake Cursor API key so the harness reports connected in screenshots. */
async function seedFakeHarness() {
  const dbUrl = `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`;
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      // settings values are read back with JSON.parse (settingsStore) — store
      // the sealed string as a JSON string literal
      [SETTINGS_CURSOR_API_KEY, JSON.stringify(seal(FAKE_CURSOR_KEY, dbUrl))]
    );
    console.log('seeded fake (sealed) Cursor harness key');
  } finally {
    await client.end();
  }
}

/** Bind the seeded demo flow to the builtin SDLC template.
 *
 * seed-demo-flow.mjs creates the flow row directly (no template binding), but
 * /api/graph resolves a flow's graph through flows.template_id — without the
 * binding the cockpit shows "Graph failed to load" and draws no edges. This
 * mirrors what FlowFactory does at flow creation: bind template_id and persist
 * the creation-time template snapshot onto flows.template_graph.
 */
const SDLC_TEMPLATE_ID = 'tpl_sdlc_loop';
const CUSTOM_TEMPLATE_ID = 'tpl_demo_custom';

async function bindFlowTemplate() {
  const dbUrl = `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`;
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    const tpl = (
      await client.query(`SELECT id, version, trigger FROM flow_templates WHERE id = $1`, [SDLC_TEMPLATE_ID])
    ).rows[0];
    if (!tpl) throw new Error(`builtin template ${SDLC_TEMPLATE_ID} not found — run migrations first`);
    const nodes = (
      await client.query(
        `SELECT n.node_key, n.node_template_id, n.label, n.join_mode, n.config, n.trigger, n.input_map, n.x, n.y,
                nt.key AS nt_key, nt.kind AS nt_kind, nt.name AS nt_name
         FROM flow_template_nodes n JOIN node_templates nt ON nt.id = n.node_template_id
         WHERE n.template_id = $1 ORDER BY n.created_at`,
        [SDLC_TEMPLATE_ID]
      )
    ).rows;
    const edges = (
      await client.query(
        `SELECT from_key, to_key, kind, label, condition FROM flow_template_edges WHERE template_id = $1 ORDER BY created_at`,
        [SDLC_TEMPLATE_ID]
      )
    ).rows;
    const graph = {
      templateId: tpl.id,
      version: tpl.version,
      flowTrigger: tpl.trigger ?? { type: 'manual' },
      nodes: nodes.map(n => ({
        key: n.node_key,
        defKey: n.nt_kind === 'builtin' ? n.nt_key : n.node_template_id,
        nodeTemplateId: n.node_template_id,
        catalogKind: n.nt_kind,
        label: n.label ?? n.nt_name,
        joinMode: n.join_mode,
        config: n.config ?? {},
        trigger: n.trigger,
        inputMap: n.input_map ?? {},
        x: n.x,
        y: n.y,
      })),
      edges: edges.map(e => ({ from: e.from_key, to: e.to_key, kind: e.kind, label: e.label, condition: e.condition })),
    };
    const res = await client.query(
      `UPDATE flows SET template_id = $1, template_graph = $2::jsonb, updated_at = now()
       WHERE name = 'DEMO-142 flow'`,
      [SDLC_TEMPLATE_ID, JSON.stringify(graph)]
    );
    console.log(`bound ${SDLC_TEMPLATE_ID} onto ${res.rowCount} demo flow(s)`);
  } finally {
    await client.end();
  }
}

/** Duplicate the builtin SDLC template as an editable custom one.
 *
 * The builtin template opens read-only in the builder; the README screenshot
 * should show the editable canvas, so seed a normal (non-builtin) copy.
 */
async function duplicateSdlcTemplate() {
  const dbUrl = `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`;
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    const exists = (await client.query(`SELECT 1 FROM flow_templates WHERE id = $1`, [CUSTOM_TEMPLATE_ID])).rowCount;
    if (exists) return;
    await client.query(
      `INSERT INTO flow_templates (id, name, description, version, is_builtin, trigger, created_at, updated_at)
       SELECT $1, 'SDLC loop (custom)', description, version, false, trigger, now(), now()
       FROM flow_templates WHERE id = $2`,
      [CUSTOM_TEMPLATE_ID, SDLC_TEMPLATE_ID]
    );
    await client.query(
      `INSERT INTO flow_template_nodes (id, template_id, node_key, node_template_id, label, trigger, join_mode, config, input_map, x, y, created_at, updated_at)
       SELECT 'ftn_demo_' || node_key, $1, node_key, node_template_id, label, trigger, join_mode, config, input_map, x, y, now(), now()
       FROM flow_template_nodes WHERE template_id = $2`,
      [CUSTOM_TEMPLATE_ID, SDLC_TEMPLATE_ID]
    );
    await client.query(
      `INSERT INTO flow_template_edges (id, template_id, from_key, to_key, kind, label, condition, created_at, updated_at)
       SELECT 'fte_demo_' || from_key || '_' || to_key, $1, from_key, to_key, kind, label, condition, now(), now()
       FROM flow_template_edges WHERE template_id = $2`,
      [CUSTOM_TEMPLATE_ID, SDLC_TEMPLATE_ID]
    );
    console.log(`duplicated ${SDLC_TEMPLATE_ID} as editable ${CUSTOM_TEMPLATE_ID}`);
  } finally {
    await client.end();
  }
}

if (RESET) {
  await dropDatabase();
  console.log('screenshot database reset done');
  process.exit(0);
}

await dropDatabase();
await createDatabase();

// migrate (the deploy also seeds the builtin template starters)
console.log('migrating…');
const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy', '--config', 'prisma7.config.ts'], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}` },
});
if (migrate.status !== 0) {
  throw new Error(`prisma migrate deploy failed with exit code ${migrate.status}`);
}

await seedFakeRepo();
await seedFakeHarness();

console.log('seeding demo flow (DEMO-142 SDLC)…');
runScript('seed-demo-flow.mjs');
await bindFlowTemplate();
await duplicateSdlcTemplate();
console.log('seeding custom-template demo (DEMO-201)…');
runScript('seed-custom-flow.mjs');

console.log(
  `\nscreenshot database ready: ${SCREENSHOT_DB_NAME}\n` +
    `run: DATABASE_URL=postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME} PORT=3100 npm run dev`
);
