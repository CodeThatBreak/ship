"use client";
/**
 * The http node's secrets chip group (Phase 6), extracted from
 * ConfigFieldRow.tsx: the configured secret names (GET /api/settings — names
 * only, values never leave the server) as chips that insert
 * `{{secrets.NAME}}` into the field. With no configured secrets the helper
 * stays quiet; the Settings form explains where to add them.
 */
export function SecretsChipGroup({
  names,
  onInsert,
}: {
  names: string[];
  onInsert: (ref: string) => void;
}) {
  if (names.length === 0) return null;
  return (
    <div className="flex gap-1 flex-wrap items-center">
      <span className="text-[10.5px] text-muted-foreground">Secrets</span>
      {names.map((name) => (
        <button
          key={name}
          type="button"
          title={`Insert {{secrets.${name}}}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onInsert(`{{secrets.${name}}}`)}
          className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-mono text-muted-foreground transition-colors hover:border-info/50 hover:text-foreground"
        >
          {name}
        </button>
      ))}
    </div>
  );
}
