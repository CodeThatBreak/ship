/** Trimmed badge label, falling back when the provider sent nothing usable. */
export const badgeLabel = (value: string | null | undefined, fallback: string): string => {
  if (!value) return fallback;
  const label = value.trim();
  return label || fallback;
};
