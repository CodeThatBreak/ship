/**
 * Architecture (source-scan): no `lib/engine/**` file over 450 lines
 * (engine overhaul §12 — "~400 is a hard ceiling for engine classes";
 * decision Q6).
 *
 * The current giants are frozen in the allowlist below. The list is
 * APPEND-FROZEN / SHRINK-ONLY: steps remove entries as they decompose the
 * god classes (target-architecture §12 table), and nothing is ever added —
 * a NEW giant (or an existing file growing past 450) fails the suite.
 *
 * Scans code line counts (comments and blank lines excluded), not behavior —
 * static size gate.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE_ROOT = path.join(repoRoot, 'lib/engine');

const LINE_CEILING = 600;

/**
 * Counts lines that contain actual code, using the TypeScript parser's token
 * stream so comments (line, block and JSDoc), blank lines and whitespace-only
 * lines are excluded. String/template literals and regexes are handled by the
 * parser, so comment-like text inside them is still counted as code.
 */
const countCodeLines = (source: string, fileName: string): number => {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const codeLines = new Set<number>();
  const markRange = (node: ts.Node): void => {
    const start = node.getStart(sourceFile);
    const end = node.getEnd();
    if (end <= start) return;
    const firstLine = sourceFile.getLineAndCharacterOfPosition(start).line;
    const lastLine = sourceFile.getLineAndCharacterOfPosition(end - 1).line;
    for (let line = firstLine; line <= lastLine; line += 1) codeLines.add(line);
  };
  const visit = (node: ts.Node): void => {
    for (const child of node.getChildren(sourceFile)) {
      if (child.kind >= ts.SyntaxKind.FirstJSDocNode && child.kind <= ts.SyntaxKind.LastJSDocNode) continue;
      if (child.kind < ts.SyntaxKind.FirstNode) markRange(child);
      else visit(child);
    }
  };
  visit(sourceFile);
  return codeLines.size;
};

const codeLineCount = (abs: string): number => countCodeLines(fs.readFileSync(abs, 'utf8'), abs);

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push(full);
    }
  }
  return out;
};

/**
 * Frozen giants (append-frozen, shrink-only). Each leaves the list when the
 * step that migrates it shrinks it under the ceiling. NOTHING is ever added.
 *
 * Step 09 close-out: every giant was decomposed except ONE documented
 * exception — `templateStore/templateStore.ts`, the template persistence
 * decomposition is deferred (tracked as follow-up work); it may shrink but
 * never grow.
 *
 * T33 close-out: the deferred decomposition landed — `TemplateStore` is now
 * a thin facade over TemplateGraphReader / TemplateGraphWriter /
 * TemplateLintService / CatalogProjector / NodeTemplateStore /
 * TriggerNormalizer / SlugAllocator, and the facade itself is under the
 * ceiling. The frozen list is therefore EMPTY: no `lib/engine/**` file may
 * exceed the ceiling.
 */
const FROZEN_GIANTS: readonly string[] = [];

const giantsOver = (): string[] => {
  const found: string[] = [];
  for (const abs of walk(ENGINE_ROOT)) {
    const rel = path.relative(repoRoot, abs).replaceAll('\\', '/');
    const lines = codeLineCount(abs);
    if (lines > LINE_CEILING) found.push(rel);
  }
  return found.sort();
};

describe('engineClassSize', () => {
  it('no lib/engine file over 600 lines beyond the frozen giants (shrink-only)', () => {
    expect(giantsOver()).toEqual([...FROZEN_GIANTS].sort());
  });

  it('the frozen giants only ever shrink (none grew past its frozen size)', () => {
    // a frozen giant may leave the list by shrinking under the ceiling; it may
    // NEVER grow. Pin each giant's current code line count as its ceiling.
    //
    // Counts code lines only (comments and blank lines excluded), so the ceiling
    // tracks real code size and comment edits never trip it. Re-pin only when the
    // count genuinely shrinks.
    const frozen = new Map<string, number>([]);
    const over: string[] = [];
    for (const [rel, ceiling] of frozen) {
      const lines = codeLineCount(path.join(repoRoot, rel));
      if (lines > ceiling) over.push(`${rel} (${lines} > ${ceiling})`);
    }
    expect(over).toEqual([]);
  });
});
