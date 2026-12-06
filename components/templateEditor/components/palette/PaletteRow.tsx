/**
 * A pickable persisted-row palette entry: icon, name, description, and the
 * grip (or a lock with a reason — e.g. the second Start node). The grip is
 * the row's affordance, revealed on hover/focus; a lock is always visible.
 */
import { GripVertical, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NodeCatalogEntry } from '../../hooks/useNodeCatalog';
import { iconForIconName } from '../../icons';
import { PALETTE_ROW, PALETTE_ROW_TEXT } from '../../constants/paletteStyles';

export function PaletteRow({
  n,
  disabled,
  lockTitle,
  onAdd,
}: {
  n: NodeCatalogEntry;
  disabled?: boolean;
  lockTitle?: string;
  /** the palette's placement callback (stable) — one placement per row,
   *  the row hands over its own identity; no handlers minted in `.map()` */
  onAdd: (rowId: string, isBuiltin: boolean, catalogKey: string, name: string) => void;
}) {
  const Icon = iconForIconName(n.icon, n.isBuiltin ? n.key : n.kind, n.key);
  return (
    <button
      onClick={() => onAdd(n.id, n.isBuiltin, n.key, n.name)}
      disabled={disabled}
      className={cn(
        PALETTE_ROW.base,
        disabled ? PALETTE_ROW.disabled : PALETTE_ROW.enabled,
      )}
      title={lockTitle ?? (disabled ? "Read-only template — duplicate from the gallery to edit" : `Add ${n.name}`)}
    >
      <Icon size={14} className={cn("shrink-0", n.kind === "decision" ? "text-violet-300" : "text-muted-foreground")} />
      <span className="flex-1 min-w-0">
        <span className={PALETTE_ROW_TEXT.name}>{n.name}</span>
        {n.description && <span className={PALETTE_ROW_TEXT.description}>{n.description}</span>}
      </span>
      {lockTitle ? (
        <Lock size={12} className="shrink-0 text-muted-foreground" />
      ) : (
        <GripVertical
          size={12}
          className={cn(
            "shrink-0 text-muted-foreground transition-opacity duration-150",
            disabled ? "invisible" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
          )}
        />
      )}
    </button>
  );
}
