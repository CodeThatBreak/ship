/**
 * Clone the development database for feature-branch isolation (npm run
 * db:clone — see docs/plans/verify-sandbox-node.md, Task I.2): create the
 * work database as a copy of the source database, so the branch's dev
 * server is fully functional (templates, settings, integration
 * credentials, existing flows) without ever writing the real DB.
 *
 * Usage: npm run db:clone [-- --to <name>]   (idempotent — an existing
 * target is reused; nothing is ever dropped)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

// The Prisma CLI and `pg` do not read `.env` on their own; load it so this
// script targets the same Postgres instance (and port) the app does.
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

/** Source database URL (DATABASE_URL from .env, mirroring the app's default). */
const sourceUrl = process.env.DATABASE_URL?.trim() || 'postgresql://devflow:devflow@localhost:5432/devflow';

const databaseNameFromUrl = url => {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, '').split('?')[0]);
  } catch {
    return '';
  }
};

const sourceDb = databaseNameFromUrl(sourceUrl);
if (!sourceDb) {
  console.error(`Cannot parse a database name out of ${sourceUrl} — refusing to run.`);
  process.exit(1);
}

// Target: the --to CLI arg, then DEVFLOW_WORK_DB, then devflow_work.
const toFlagIndex = process.argv.indexOf('--to');
const toEquals = process.argv.find(arg => arg.startsWith('--to='));
const toArg =
  toFlagIndex !== -1
    ? (process.argv[toFlagIndex + 1] ?? '')
    : toEquals !== undefined
      ? toEquals.slice('--to='.length)
      : undefined;
const targetFrom = toArg !== undefined ? toArg : process.env.DEVFLOW_WORK_DB;
if (targetFrom !== undefined && targetFrom.trim() === '') {
  console.error('Target database name (--to / DEVFLOW_WORK_DB) is empty — refusing to run.');
  process.exit(1);
}
const targetDb = (targetFrom ?? 'devflow_work').trim();
if (sourceDb === targetDb) {
  console.error(`Target database "${targetDb}" is the same as the source "${sourceDb}" — refusing to clone onto itself.`);
  process.exit(1);
}

// Target URL = source URL with only the database name swapped (same
// host/port/credentials).
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = `/${encodeURIComponent(targetDb)}`;

// ── clone the database (admin connection → `postgres`) ────────────────────────
const adminUrl = new URL(sourceUrl);
adminUrl.pathname = '/postgres';
const admin = new pg.Client({ connectionString: adminUrl.toString() });
await admin.connect();
try {
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [targetDb]);
  if (exists.rowCount === 0) {
    await admin.query(
      `CREATE DATABASE "${targetDb.replace(/"/g, '""')}" TEMPLATE "${sourceDb.replace(/"/g, '""')}"`
    );
    console.log(`cloned ${sourceDb} → ${targetDb}`);
  } else {
    console.log(`${targetDb} already exists — reusing`);
  }
} catch (error) {
  // Postgres refuses a template clone while the source has open connections.
  if (error?.code === '55006' || /being accessed by other users/.test(error?.message ?? '')) {
    console.error('stop the dev server (and anything else holding devflow open), then re-run');
    process.exit(1);
  }
  throw error;
} finally {
  await admin.end();
}

console.log(`set: DATABASE_URL=${targetUrl.toString()}`);
