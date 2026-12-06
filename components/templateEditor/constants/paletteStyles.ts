/**
 * The palette's shared chrome: pickable-row classes, the uppercase section
 * label, row type, and standing copy. One spelling home so PaletteRow,
 * KindRow, PaletteGroup, PaletteLibrary and PaletteSkeleton render
 * typographically identical surfaces (the palette reads as one list, not
 * five files).
 */

/** The pickable row chrome (PaletteRow + KindRow). Each row rests on a soft
 *  muted fill (the palette reads as a stack of chips); enabled and disabled
 *  are separate strings so hover/press never apply to a disabled row. */
export const PALETTE_ROW = {
  base: "group flex w-full min-w-0 items-center gap-2 rounded-md bg-muted/30 px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
  enabled: "hover:bg-muted/60 active:bg-muted/80 text-foreground",
  disabled: "cursor-not-allowed text-muted-foreground opacity-60",
} as const;

/** The row's type: 13px medium name over an 11px muted description. */
export const PALETTE_ROW_TEXT = {
  name: "block text-[13px] font-medium leading-tight truncate",
  description: "mt-0.5 block text-[11px] leading-tight text-muted-foreground truncate",
} as const;

/** The uppercase section label every palette group header uses. */
export const PALETTE_SECTION_LABEL =
  "text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80";

/** The palette's standing copy (empty / error / read-only states). */
export const PALETTE_COPY = {
  /** This-template section, no local rows yet */
  EMPTY_LOCAL_BODY: "Nodes you create here stay in this template.",
  EMPTY_LOCAL_ACTION: "Template Nodes page",
  /** Library section, no shared rows yet */
  EMPTY_LIBRARY_BODY: "No shared reusable nodes yet.",
  EMPTY_LIBRARY_ACTION: "Template Nodes page",
  /** catalog fetch failed */
  ERROR_BODY: "Couldn't load the node catalog.",
  ERROR_ACTION: "Retry",
  /** read-only built-in note (pinned footer) */
  READONLY_NOTE: "Built-in template is read-only — duplicate it from the gallery to edit.",
} as const;
