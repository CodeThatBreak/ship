/** Shared dotted-canvas treatment for the DAG surface and its loading state. */
export const GRAPH_SURFACE_STYLE = {
  backgroundColor: "color-mix(in oklab, var(--background) 92%, var(--card) 8%)",
  backgroundImage:
    "radial-gradient(circle at 1px 1px, color-mix(in oklab, var(--muted-foreground) 18%, transparent) 1px, transparent 0)",
  backgroundSize: "16px 16px",
  backgroundPosition: "0 0",
} as const;
