/**
 * Architecture (source-scan, `noRawSqlOutsideContainment.test.ts` pattern):
 * the `nodeSharedExports` barrel is deleted (T34, AGENTS.md §2.3) and must
 * not come back, and no NEW re-export barrel may appear directly under
 * `lib/engine/nodes/shared/`.
 *
 * Scope notes:
 * - Import scan covers the source trees (`lib`, `app`, `components`, `hooks`,
 *   `constants`, `types`, `modules`, `tests`, `scripts`, `worker`); this test
 *   file itself is excluded because its no-op-guard samples below contain the
 *   literal shapes being scanned for.
 * - Barrel-file scan is scoped to DIRECT children of `nodes/shared/`:
 *   the sanctioned subdomain facades in subfolders
 *   (`agent/replyEnvelope/replyEnvelopeExports.ts`,
 *   `agent/outputError/outputErrorExports.ts`) are intentional public
 *   surfaces of those subdomains and are not flagged.
 * - The renderer cycle check pins the one-directional dependency:
 *   `templateComposer` imports `templateRenderer`; `templateRenderer` must
 *   not import `templateComposer` (the fluent `compose` factory moved to
 *   `TemplateComposer.compose`, T34).
 *
 * The ESLint mirror is `devflow/no-node-shared-barrel`
 * (`eslint/rules/devflowPlugin.mjs`, wired in `eslint.config.mjs`).
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHARED_ROOT = path.join(repoRoot, 'lib/engine/nodes/shared');
const SELF_REL = 'tests/architecture/noNodeSharedBarrel.test.ts';

const SCAN_ROOTS = ['lib', 'app', 'components', 'hooks', 'constants', 'types', 'modules', 'tests', 'scripts', 'worker'];

const walk = (dir: string, out: string[] = []): string[] => {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(full, out);
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
};

/** Shapes that reference the deleted barrel; `sample`/`nonSample` pin the matchers. */
const BARREL_IMPORT_MARKERS: { name: string; pattern: RegExp; sample: string; nonSample?: string }[] = [
  {
    name: "static import from '…/nodeSharedExports'",
    pattern: /\bfrom\s+['"][^'"]*nodeSharedExports['"]/,
    sample: "import { nodeSupport } from '../../shared/nodeSharedExports';",
    nonSample: "import { nodeSupport } from '../../shared/nodeSupport';",
  },
  {
    name: "dynamic / type import('…/nodeSharedExports')",
    pattern: /\bimport\s*\(\s*['"][^'"]*nodeSharedExports['"]/,
    sample: "type T = import('./shared/nodeSharedExports').FlowCtx;",
    nonSample: "type T = import('./shared/runContext/types/flowContext').FlowCtx;",
  },
  {
    name: "side-effect import '…/nodeSharedExports'",
    pattern: /^\s*import\s+['"][^'"]*nodeSharedExports['"]/m,
    sample: "import '../../shared/nodeSharedExports';",
  },
];

/** A re-export declaration: `export { … } from '…'` / `export * from '…'` (incl. multiline braces). */
const REEXPORT_PATTERN = /export\s+(?:type\s+)?(?:\{[\s\S]{0,400}?\}|\*)\s+from\s+['"][^'"]+['"]/;

type Match = { file: string; marker: string };

const scanBarrelImports = (): Match[] => {
  const found: Match[] = [];
  for (const root of SCAN_ROOTS) {
    for (const abs of walk(path.join(repoRoot, root))) {
      const rel = path.relative(repoRoot, abs).replaceAll('\\', '/');
      if (rel === SELF_REL) continue;
      const text = fs.readFileSync(abs, 'utf8');
      for (const marker of BARREL_IMPORT_MARKERS) {
        if (marker.pattern.test(text)) found.push({ file: rel, marker: marker.name });
      }
    }
  }
  return found;
};

const directSharedFiles = (): string[] =>
  fs
    .readdirSync(SHARED_ROOT, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'))
    .map(entry => path.join(SHARED_ROOT, entry.name));

const RENDERER_PATH = path.join(SHARED_ROOT, 'templateRenderer.ts');
const COMPOSER_PATH = path.join(SHARED_ROOT, 'templateComposer.ts');
const IMPORTS_COMPOSER =
  /\b(?:from\s+['"][^'"]*templateComposer['"]|import\s*\(\s*['"][^'"]*templateComposer['"]|require\s*\(\s*['"][^'"]*templateComposer['"])/;
const IMPORTS_RENDERER =
  /\b(?:from\s+['"][^'"]*templateRenderer['"]|import\s*\(\s*['"][^'"]*templateRenderer['"]|require\s*\(\s*['"][^'"]*templateRenderer['"])/;

describe('noNodeSharedBarrel (T34)', () => {
  it('no file imports nodeSharedExports', () => {
    const offenders = scanBarrelImports();
    expect(offenders.map(({ file, marker }) => `${file}: ${marker}`)).toEqual([]);
  });

  it('nodeSharedExports.ts stays deleted', () => {
    expect(fs.existsSync(path.join(SHARED_ROOT, 'nodeSharedExports.ts'))).toBe(false);
  });

  it('no direct child of nodes/shared is a re-export barrel', () => {
    const offenders = directSharedFiles()
      .filter(abs => REEXPORT_PATTERN.test(fs.readFileSync(abs, 'utf8')))
      .map(abs => path.relative(repoRoot, abs).replaceAll('\\', '/'))
      .sort();
    expect(offenders).toEqual([]);
  });

  it('templateRenderer/templateComposer dependency is one-directional (no cycle)', () => {
    const renderer = fs.readFileSync(RENDERER_PATH, 'utf8');
    const composer = fs.readFileSync(COMPOSER_PATH, 'utf8');
    expect(IMPORTS_COMPOSER.test(renderer)).toBe(false);
    expect(IMPORTS_RENDERER.test(composer)).toBe(true);
  });

  it("the scan's markers match barrel shapes (no-op guard)", () => {
    for (const { name, pattern, sample, nonSample } of BARREL_IMPORT_MARKERS) {
      expect(pattern.test(sample), `marker cannot catch its own shape: ${name}`).toBe(true);
      if (nonSample) {
        expect(pattern.test(nonSample), `marker false-positives on prose: ${name}`).toBe(false);
      }
    }
    expect(REEXPORT_PATTERN.test("export { nodeSupport } from './container';")).toBe(true);
    expect(REEXPORT_PATTERN.test("export * from './container';")).toBe(true);
    expect(REEXPORT_PATTERN.test('export class TemplateRenderer {}')).toBe(false);
    expect(IMPORTS_COMPOSER.test("import { TemplateComposer } from './templateComposer';")).toBe(true);
    expect(IMPORTS_RENDERER.test("import { TemplateComposer } from './templateComposer';")).toBe(false);
  });
});
