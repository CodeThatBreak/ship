import { cn as mergeClassNames } from "cn";

/** Tailwind-aware className composition (single `cn` entry point for app + shadcn). */
export const cn = mergeClassNames;

/** Compare JSON-compatible values by their serialized form. */
export const jsonEqual = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);
