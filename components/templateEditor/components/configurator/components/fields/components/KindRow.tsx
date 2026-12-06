/**
 * A New-node row: same chrome as a palette row, but it places a draft def
 * (nothing persists until Save). The description is the kind's standing copy
 * (NODE_KIND_DESCRIPTIONS — the create dialog's wording).
 */
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";
import { NODE_KIND } from "@/constants/nodeKind";
import { NODE_KIND_DESCRIPTIONS } from '../../../../../boilerplate';
import type { AuthorKind } from '../../../../../hooks/usePaletteCatalog';
import { iconForIconName } from '../../../../../icons';
import { PALETTE_ROW, PALETTE_ROW_TEXT } from '@/components/templateEditor/constants/paletteStyles';

/** Title for the New-node rows (the same text the old kind tiles carried). */
function kindNodeTitle(title: string): string {
  return `Place a blank ${title.toLowerCase()} node — drag from a handle to connect it, then author it in the drawer. Nothing is saved until you Save the template.`;
}

export function KindRow({
  kind,
  title,
  disabled,
  onAddKind,
}: {
  kind: AuthorKind;
  title: string;
  disabled?: boolean;
  /** the palette's New-node placement callback (stable) — the row hands over
   *  its own kind; no handlers minted inside the rows' `.map()` */
  onAddKind: (kind: AuthorKind) => void;
}) {
  const Icon = iconForIconName(null, kind);
  return (
    <button
      onClick={() => onAddKind(kind)}
      disabled={disabled}
      className={cn(
        PALETTE_ROW.base,
        disabled ? PALETTE_ROW.disabled : PALETTE_ROW.enabled,
      )}
      title={kindNodeTitle(title)}
    >
      <Icon
        size={14}
        className={cn("shrink-0", kind === NODE_KIND.DECISION ? "text-violet-300" : "text-muted-foreground")}
      />
      <span className="flex-1 min-w-0">
        <span className={PALETTE_ROW_TEXT.name}>{title}</span>
        <span className={PALETTE_ROW_TEXT.description}>{NODE_KIND_DESCRIPTIONS[kind]}</span>
      </span>
      <GripVertical
        size={12}
        className={cn(
          "shrink-0 text-muted-foreground transition-opacity duration-150",
          disabled ? "invisible" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      />
    </button>
  );
}
