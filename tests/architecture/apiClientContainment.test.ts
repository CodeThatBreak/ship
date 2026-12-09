/**
 * Architecture (source-scan, `noRawSqlOutsideContainment.test.ts` pattern):
 * raw client transport survives ONLY inside the containment allowlist
 * (`eslint/apiClientContainment.mjs` — shared with the ESLint ratchet).
 *
 * Rule (docs/query-mutation-infra-plan.md): client code uses the typed
 * verbs in `hooks/api/utils/apiClient.ts` or the factories built on them. Bare
 * `fetch(`, `apiFetch(`, and the legacy `fetchJson`/`postJson`/`patchJson`
 * calls anywhere else fail this suite. `apiFetchRaw(` is the sanctioned
 * hatch and is deliberately not flagged. Server routes (`app/api/**`) are
 * out of scope — this scan covers the client surface only.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_CLIENT_CONTAINMENT } from '../../eslint/apiClientContainment.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCAN_DIRS = ['components', 'hooks', 'modules', 'app'];
const ALLOWLIST = new Set(API_CLIENT_CONTAINMENT);

const isScannedFile = (rel: string): boolean =>
  (rel.endsWith('.ts') || rel.endsWith('.tsx')) && !rel.includes('.test.') && !rel.startsWith('app/api/');

const walk = (dir: string, out: string[] = []): string[] => {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
};

const scanClient = (): { file: string; marker: string }[] => {
  const found: { file: string; marker: string }[] = [];
  for (const abs of SCAN_DIRS.flatMap(dir => walk(path.join(repoRoot, dir)))) {
    const rel = path.relative(repoRoot, abs).replaceAll('\\', '/');
    if (!isScannedFile(rel) || ALLOWLIST.has(rel)) continue;
    const text = fs.readFileSync(abs, 'utf8');
    for (const marker of RAW_TRANSPORT_MARKERS) {
      if (marker.pattern.test(text)) found.push({ file: rel, marker: marker.name });
    }
  }
  return found;
};

const RAW_TRANSPORT_MARKERS: { name: string; pattern: RegExp; sample: string; nonSample?: string }[] = [
  {
    name: 'fetch(…)',
    pattern: /(?<![\w$.])fetch\s*\(/,
    sample: 'await fetch(url)',
    nonSample: 'await apiFetch(url)',
  },
  {
    name: 'apiFetch(…)',
    pattern: /\bapiFetch\s*\(/,
    sample: 'await apiFetch(url, { method: "POST" })',
    nonSample: 'await apiFetchRaw(url)',
  },
  {
    name: 'fetchJson/postJson/patchJson(…)',
    // Optional type arguments: the legacy helpers are called generically
    // (`fetchJson<Row[]>(…)`) all over the frozen offenders.
    pattern: /\b(fetchJson|postJson|patchJson)\s*(?:<[\s\S]{0,120}?>)?\s*\(/,
    sample: 'await postJson<{ ok: true }>(url, JSON.stringify(body))',
    nonSample: 'await apiPost(url, body)',
  },
];

describe('apiClientContainment', () => {
  it('no raw client transport outside the containment allowlist', () => {
    const offenders = scanClient();
    expect(offenders.map(({ file, marker }) => `${file}: ${marker}`)).toEqual([]);
  });

  it('every allowlisted file exists and still carries a raw marker', () => {
    for (const rel of ALLOWLIST) {
      const abs = path.join(repoRoot, rel);
      expect(fs.existsSync(abs), `allowlist entry missing: ${rel}`).toBe(true);
      const text = fs.readFileSync(abs, 'utf8');
      expect(
        RAW_TRANSPORT_MARKERS.some(marker => marker.pattern.test(text)),
        `allowlist entry no longer matches any raw marker. Drop it: ${rel}`
      ).toBe(true);
    }
  });

  it("the scan's markers match raw shapes (no-op guard)", () => {
    for (const { name, pattern, sample, nonSample } of RAW_TRANSPORT_MARKERS) {
      expect(pattern.test(sample), `marker cannot catch its own shape: ${name}`).toBe(true);
      if (nonSample) {
        expect(pattern.test(nonSample), `marker false-positives on sanctioned shape: ${name}`).toBe(false);
      }
    }
  });
});
