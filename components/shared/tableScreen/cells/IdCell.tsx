'use client';
import { EmptyCell } from './EmptyCell';

/**
 * Standard identifier cell (ticket key, ticket/Bug/Zen id, …): mono, muted,
 * truncated never. Pass `href` to render it as an external link.
 */
export const IdCell = ({ value, href }: { value: string; href?: string }) => {
  if (!value) return <EmptyCell />;
  if (!href) {
    return (
      <span title={value} className="font-mono text-[12px] whitespace-nowrap text-muted-foreground">
        {value}
      </span>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={value}
      className="font-mono text-[12px] whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground"
    >
      {value}
    </a>
  );
};
