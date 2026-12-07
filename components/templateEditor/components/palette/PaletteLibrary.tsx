/**
 * The palette's Library section (the shared reusable nodes, authored on the
 * Template Nodes page (/templates/nodes) — collapsed by default so the
 * default path stays short). Rows group by authoring kind; leftover kinds
 * land under "Other".
 */
import Link from 'next/link';
import { ChevronDown, ChevronRight, Library } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NodeCatalogEntry } from '../../hooks/useNodeCatalog';
import type { LibraryKindGroup } from '../../hooks/usePaletteCatalog';
import { PALETTE_COPY, PALETTE_SECTION_LABEL } from '../../constants/paletteStyles';
import { PaletteRow } from './PaletteRow';

export function PaletteLibrary({
  open,
  onToggle,
  libByKind,
  other,
  readonly,
  onAddCatalogNode,
}: {
  open: boolean;
  onToggle: () => void;
  libByKind: LibraryKindGroup[];
  /** Library rows whose kind isn't one of the grouped author kinds */
  other: NodeCatalogEntry[];
  readonly: boolean;
  /** placing a persisted catalog node on the canvas (unconnected; the host places it) */
  onAddCatalogNode: (rowId: string, isBuiltin: boolean, catalogKey: string, name: string) => void;
}) {
  const libraryCount = libByKind.reduce((m, g) => m + g.entries.length, 0) + other.length;
  return (
    <section className="px-2 pb-3 pt-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          'flex w-full items-center gap-1.5 rounded-md px-1.5 pb-1 text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
          PALETTE_SECTION_LABEL
        )}
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <Library size={12} className="text-muted-foreground" />
        Library
        {libraryCount > 0 && (
          <span className="ml-auto text-[10px] normal-case tracking-normal tabular-nums text-muted-foreground/60">
            {libraryCount}
          </span>
        )}
      </button>
      {open && (
        <div className="grid gap-1.5 pt-1">
          {libraryCount === 0 && (
            <div className="grid gap-0.5 px-2 py-1">
              <p className="m-0 text-[11px] leading-snug text-muted-foreground">{PALETTE_COPY.EMPTY_LIBRARY_BODY}</p>
              <Link
                href="/templates/nodes"
                className="text-[11px] leading-snug text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
              >
                {PALETTE_COPY.EMPTY_LIBRARY_ACTION}
              </Link>
            </div>
          )}
          {libByKind.map(g => (
            <div key={g.kind} className="grid">
              <div className="px-2 pb-1 pt-1.5 text-[10px] font-medium text-muted-foreground/60">{g.title} nodes</div>
              <div className="grid gap-1.5">
                {g.entries.map(n => (
                  <PaletteRow key={n.id} n={n} disabled={readonly} onAdd={onAddCatalogNode} />
                ))}
              </div>
            </div>
          ))}
          {other.length > 0 && (
            <div className="grid">
              <div className="px-2 pb-1 pt-1.5 text-[10px] font-medium text-muted-foreground/60">Other</div>
              <div className="grid gap-1.5">
                {other.map(n => (
                  <PaletteRow key={n.id} n={n} disabled={readonly} onAdd={onAddCatalogNode} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
