import 'server-only';

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 500);
