import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PANEL_TABS_LIST_CLASS } from '@/components/flows/panels/constants/tabs';

const componentsRoot = join(process.cwd(), 'components');
const allowedFiles = new Set([
  join(componentsRoot, 'shared', 'ControlledTabs.tsx'),
  join(componentsRoot, 'ui', 'tabs.tsx'),
]);

const componentFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return componentFiles(path);
    return entry.isFile() && path.endsWith('.tsx') ? [path] : [];
  });

describe('tab composition', () => {
  it('keeps low-level tablist and trigger composition in the shared wrapper', () => {
    const offenders = componentFiles(componentsRoot)
      .filter(path => !allowedFiles.has(path))
      .filter(path => /\b(?:TabsList|TabsTrigger)\b/.test(readFileSync(path, 'utf8')))
      .map(path => relative(process.cwd(), path));

    expect(offenders).toEqual([]);
  });

  it('keeps node panel tab strips opaque under sticky positioning', () => {
    expect(PANEL_TABS_LIST_CLASS).toContain('bg-background');
    expect(PANEL_TABS_LIST_CLASS).not.toContain('bg-transparent');
  });

  it('keeps the node configurator tab strip opaque under sticky positioning', () => {
    const source = readFileSync(
      join(componentsRoot, 'templateEditor/components/configurator/NodeConfigurator.tsx'),
      'utf8'
    );
    const listClassName = source.match(/listClassName="([^"]*)"/)?.[1];
    // bg-popover matches the sheet surface the configurator renders on;
    // a transparent strip lets scrolled content show through behind the tabs.
    expect(listClassName).toContain('bg-popover');
    expect(listClassName).not.toContain('bg-transparent');
  });
});
