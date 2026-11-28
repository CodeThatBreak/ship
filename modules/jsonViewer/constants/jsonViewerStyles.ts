import type { CSSProperties } from "react";

type JsonViewerStyle = CSSProperties & Record<`--usefy-json-${string}`, string>;

/** Map the JSON viewer's CSS variables to DevFlow's dark theme tokens. */
export const JSON_VIEWER_STYLES = {
  borderRadius: "var(--radius-lg)",
  "--usefy-json-font": "var(--mono)",
  "--usefy-json-bg": "var(--background)",
  "--usefy-json-fg": "var(--foreground)",
  "--usefy-json-muted": "var(--muted-foreground)",
  "--usefy-json-border": "var(--border)",
  "--usefy-json-surface": "var(--muted)",
  "--usefy-json-hover": "color-mix(in oklab, var(--foreground) 5%, transparent)",
  "--usefy-json-active": "color-mix(in oklab, var(--info) 16%, transparent)",
  "--usefy-json-focus": "var(--ring)",
  "--usefy-json-guide": "var(--border)",
  "--usefy-json-key": "var(--chart-4)",
  "--usefy-json-string": "var(--success)",
  "--usefy-json-number": "var(--info)",
  "--usefy-json-boolean": "var(--warning)",
  "--usefy-json-null": "var(--muted-foreground)",
  "--usefy-json-special": "var(--destructive)",
  "--usefy-json-punct": "var(--muted-foreground)",
  "--usefy-json-match": "color-mix(in oklab, var(--warning) 30%, transparent)",
  "--usefy-json-match-current": "color-mix(in oklab, var(--warning) 50%, transparent)",
} as const satisfies JsonViewerStyle;
