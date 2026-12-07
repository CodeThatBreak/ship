'use client';
/**
 * The builder's left panel (Phase 5B, restructured): four sections.
 *
 *   Standard      — the built-in SDLC catalog rows (Start · Plan · Build · …);
 *                   picking places an instance of the persisted row.
 *   New node      — Agent / Decision / HTTP / Script rows: each places an
 *                   in-memory draft instance (`nodeTemplateId: "draft:<n>"`
 *                   with its def in the draft's pendingDefs). Nothing is
 *                   created server-side at click time — on Save the row is
 *                   born scoped to THIS template.
 *   This template — the declarative rows created here (template-local:
 *                   node_templates rows owned by this template). Picking
 *                   places an instance of the real row. They never leave this
 *                   template — shared reusable nodes are authored on the
 *                   Template Nodes page instead.
 *   Library       — the shared reusable custom nodes, managed on the
 *                   Template Nodes page (/templates/nodes). Picking places
 *                   an instance of the real row.
 *
 * Declared nodes are NOT listed here; those live on the canvas and open their
 * configurator from the canvas click. Every placement puts an unconnected node
 * at the viewport center — drag from a node's handle to connect it, then
 * author it in the drawer (the single authoring surface). The catalog fetch
 * and sectioning live in `hooks/use-palette-catalog`, the rows and sections
 * in `components/`.
 */
import Link from 'next/link';
import { Lock, PanelLeftClose } from 'lucide-react';
import { Button } from '../../../ui/button';
import { ScrollArea } from '../../../ui/scroll-area';
import { KIND_GROUPS, usePaletteCatalog, type AuthorKind } from '../../hooks/usePaletteCatalog';
import { PaletteGroup } from './PaletteGroup';
import { PaletteRow } from './PaletteRow';
import { KindRow } from '../configurator/components/fields/components/KindRow';
import { PaletteSkeleton } from './PaletteSkeleton';
import { PaletteLibrary } from './PaletteLibrary';
import { PaletteRail } from './PaletteRail';
import { PALETTE_COPY } from '../../constants/paletteStyles';
import type { EditorNode } from '../../types';
import { ErrorMessage } from '@/components/shared/ErrorMessage';

export interface NodePaletteProps {
  /** the owning template — scopes the catalog fetch (which rows are local) */
  templateId: string;
  /** the template's nodes — used to disable the Start entry once one exists */
  nodes: EditorNode[];
  readonly: boolean;
  /** bumped after a Save that may have created catalog rows (Phase 2) —
   *  the cached catalog is re-fetched so new Library rows show up */
  catalogEpoch?: number;
  /** placing a persisted catalog node on the canvas (unconnected; the host places it) */
  onAddCatalogNode: (rowId: string, isBuiltin: boolean, catalogKey: string, name: string) => void;
  /** a New-node row: place an in-memory draft instance of the kind */
  onAddKindNode: (kind: AuthorKind) => void;
}

export default function NodePalette({
  templateId,
  nodes,
  readonly,
  catalogEpoch = 0,
  onAddCatalogNode,
  onAddKindNode,
}: NodePaletteProps) {
  const {
    open,
    expand,
    collapse,
    libraryOpen,
    toggleLibrary,
    isPending,
    isError,
    refetchCatalog,
    catalogData,
    builtins,
    localEntries,
    libByKind,
    other,
    localCount,
    totalCount,
    hasStart,
  } = usePaletteCatalog({ templateId, nodes, catalogEpoch });

  if (!open) {
    return <PaletteRail onOpen={expand} />;
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col min-h-0 border-r border-border bg-card" aria-label="Node palette">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className="text-[13px] font-semibold tracking-[-0.01em]">Nodes</span>
        {!isPending && totalCount > 0 && (
          <span className="text-[11px] tabular-nums text-muted-foreground">{totalCount}</span>
        )}
        <div className="flex-1" />
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-foreground"
          onClick={collapse}
          title="Collapse panel"
        >
          <PanelLeftClose size={16} />
        </Button>
      </div>

      <ScrollArea className="flex-1">
        <div className="pb-2">
          {isPending && <PaletteSkeleton />}
          {isError && (
            <div className="grid gap-2 px-3 py-4">
              <ErrorMessage
                message={PALETTE_COPY.ERROR_BODY}
                action={{
                  label: PALETTE_COPY.ERROR_ACTION,
                  onClick: () => void refetchCatalog(),
                }}
              />
            </div>
          )}
          {catalogData != null && builtins.length > 0 && (
            <PaletteGroup title="Standard">
              {builtins.map(n => {
                const isStart = n.key === 'start';
                const locked = isStart && hasStart;
                return (
                  <PaletteRow
                    key={n.id}
                    n={n}
                    disabled={readonly || locked}
                    lockTitle={locked ? 'Only one Start node per template' : undefined}
                    onAdd={onAddCatalogNode}
                  />
                );
              })}
            </PaletteGroup>
          )}

          {catalogData != null && (
            <PaletteGroup title="New node">
              {KIND_GROUPS.map(g => (
                <KindRow key={g.kind} kind={g.kind} title={g.title} disabled={readonly} onAddKind={onAddKindNode} />
              ))}
            </PaletteGroup>
          )}

          {/* This template: rows created here (template-local declarative rows).
              They stay private to this template — shared reusable nodes are
              authored on the Template Nodes page, not promoted from here. */}
          {catalogData != null && (
            <PaletteGroup title="This template">
              {localCount === 0 ? (
                <div className="grid gap-0.5 px-2 py-1">
                  <p className="m-0 text-[11px] leading-snug text-muted-foreground">{PALETTE_COPY.EMPTY_LOCAL_BODY}</p>
                  <Link
                    href="/templates/nodes"
                    className="text-[11px] leading-snug text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground"
                  >
                    {PALETTE_COPY.EMPTY_LOCAL_ACTION}
                  </Link>
                </div>
              ) : (
                localEntries.map(n => <PaletteRow key={n.id} n={n} disabled={readonly} onAdd={onAddCatalogNode} />)
              )}
            </PaletteGroup>
          )}

          {/* Library: the shared reusable nodes, authored on the Template Nodes
              page (/templates/nodes) — collapsed by default so the default path
              stays short */}
          {catalogData != null && (
            <PaletteLibrary
              open={libraryOpen}
              onToggle={toggleLibrary}
              libByKind={libByKind}
              other={other}
              readonly={readonly}
              onAddCatalogNode={onAddCatalogNode}
            />
          )}
        </div>
      </ScrollArea>

      {readonly && (
        <div className="flex shrink-0 items-start gap-1.5 border-t border-border px-3 py-2">
          <Lock size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
          <p className="m-0 text-[11px] leading-snug text-muted-foreground">{PALETTE_COPY.READONLY_NOTE}</p>
        </div>
      )}
    </aside>
  );
}
