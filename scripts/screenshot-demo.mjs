/**
 * Take demo screenshots against the throwaway fake-data database
 * (scripts/seed-screenshot-db.mjs) — never against a real database.
 *
 * Drives headless Chrome over the DevTools Protocol (Node's built-in
 * WebSocket — no new dependencies): opens the flow cockpit, clicks the Plan
 * node (default selection follows graph order instead), settles, and captures
 * PNGs into docs/assets/.
 *
 * Usage:
 *   node scripts/screenshot-demo.mjs [--url=http://localhost:3100] [--out=docs/assets]
 *
 * Requires: `npm run db:screenshot` first, then the app running against it:
 *   DATABASE_URL=postgresql://devflow:devflow@localhost:5432/devflow_screenshot PORT=3100 npm run dev
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';

const SCREENSHOT_DB_NAME = 'devflow_screenshot';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const args = Object.fromEntries(
  process.argv.slice(2).map(a => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return [m[1], m[2] ?? true];
  })
);
const BASE_URL = String(args.url ?? 'http://localhost:3100');
const OUT_DIR = path.resolve(String(args.out ?? 'docs/assets'));

// ── minimal CDP client over Node's built-in WebSocket ────────────────────────

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = reject;
    });
    this.ws.onmessage = msg => {
      const data = JSON.parse(String(msg.data));
      if (data.id !== undefined && this.pending.has(data.id)) {
        const { resolve, reject } = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) {
          reject(new Error(JSON.stringify(data.error)));
        } else {
          resolve(data.result);
        }
      } else if (data.method) {
        this.events.push(data);
      }
    };
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Resolve a promise when a CDP event fires AFTER registration (one-shot). */
  once(method) {
    return new Promise(resolve => {
      const check = msg => {
        const data = JSON.parse(String(msg.data));
        if (data.method === method) {
          this.ws.removeEventListener('message', check);
          resolve(data);
        }
      };
      this.ws.addEventListener('message', check);
    });
  }

  close() {
    this.ws.close();
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Launch headless Chrome with a DevTools endpoint; resolve { cdp, chrome }. */
async function launchChrome() {
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${fs.mkdtempSync(path.join('/tmp', 'devflow-shots-'))}`,
    '--remote-debugging-port=0',
    'about:blank',
  ]);
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    chrome.stderr.on('data', chunk => {
      buf += String(chunk);
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) resolve(m[1]);
    });
    chrome.on('exit', code => reject(new Error(`Chrome exited early (${code}):\n${buf}`)));
    setTimeout(() => reject(new Error(`Chrome never opened a DevTools port:\n${buf}`)), 15_000);
  });
  const port = new URL(wsUrl).port;
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.ready;
  return { cdp, chrome, port };
}

/** Navigate, wait for load, then poll until `predicateJs` evaluates truthy. */
async function goto(cdp, url, predicateJs, timeoutMs = 45_000) {
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url });
  await loaded;
  await waitFor(cdp, predicateJs, timeoutMs);
}

/** Poll `predicateJs` on the CURRENT page until it evaluates truthy (no navigation). */
async function waitFor(cdp, predicateJs, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression: predicateJs,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    if (result.value) return;
    await sleep(300);
  }
  // dump the page so a timeout is debuggable
  const { result } = await cdp.send('Runtime.evaluate', {
    expression: `document.body?.innerText?.slice(0, 400) ?? '(no body)'`,
    returnByValue: true,
  });
  throw new Error(`timeout waiting for condition. body: ${JSON.stringify(result?.value)}`);
}

async function capture(cdp, outFile) {
  await sleep(2500); // let fonts, transitions and charts settle
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(outFile, Buffer.from(data, 'base64'));
  console.log(`captured ${outFile}`);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // the DEMO-142 flow id and the SDLC template id from the fake database
  const db = new Client({
    connectionString: `postgresql://devflow:devflow@localhost:5432/${SCREENSHOT_DB_NAME}`,
  });
  await db.connect();
  const flowRows = (await db.query(`SELECT id FROM flows WHERE name = 'DEMO-142 flow' LIMIT 1`)).rows;
  const templateRows = (await db.query(`SELECT id FROM flow_templates WHERE id = 'tpl_sdlc_loop' LIMIT 1`)).rows;
  // prefer an editable (non-builtin) template for the builder screenshot
  const customTemplateRows = (
    await db.query(`SELECT id FROM flow_templates WHERE is_builtin = false ORDER BY created_at LIMIT 1`)
  ).rows;
  await db.end();
  if (!flowRows.length) throw new Error('DEMO-142 flow not found — run `npm run db:screenshot` first');
  if (!templateRows.length) throw new Error('SDLC template not found — run `npm run db:screenshot` first');
  const flowId = flowRows[0].id;
  const templateId = customTemplateRows.length ? customTemplateRows[0].id : templateRows[0].id;

  const { cdp, chrome } = await launchChrome();
  try {
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 1000,
      deviceScaleFactor: 2,
      mobile: false,
    });

    // the cockpit with the Plan node selected (default selection follows graph
    // order, so click Plan — the editable checklist is the showcase surface)
    await goto(cdp, `${BASE_URL}/flows/${flowId}`, `!!document.querySelector('button[aria-label="Select node Plan"]')`);
    await cdp.send('Runtime.evaluate', {
      expression: `document.querySelector('button[aria-label="Select node Plan"]')?.click()`,
    });
    await waitFor(
      cdp,
      `document.querySelector('button[aria-label="Select node Plan"]')?.getAttribute('aria-pressed') === 'true'`
    );
    // empty the seeded prompt prefill so the chat rail shows activity, not
    // the raw composer draft (React controlled input — use the native setter).
    // Wait for the prefill to arrive first — it loads async from the prompt
    // API and would otherwise repopulate after a too-early clear.
    await waitFor(cdp, `(document.querySelector('textarea[aria-label="Message"]')?.value?.length ?? 0) > 200`);
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const el = document.querySelector('textarea[aria-label="Message"]');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      })()`,
    });
    await waitFor(cdp, `!document.querySelector('textarea[aria-label="Message"]')?.value`);
    await capture(cdp, path.join(OUT_DIR, 'flow-screen.png'));

    // the template builder — the visual graph editor for a template
    await goto(cdp, `${BASE_URL}/templates/${templateId}`, `document.querySelectorAll('.react-flow__node').length > 0`);
    await capture(cdp, path.join(OUT_DIR, 'template-builder.png'));
  } finally {
    cdp.close();
    chrome.kill();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
