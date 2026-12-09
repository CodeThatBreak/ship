import type { ApiHttpMethod } from '@/hooks/api/types/apiTypes';

/** Content-Type sent on every JSON-encoded request body (middleware-enforced). */
export const JSON_CONTENT_TYPE = 'application/json';

/** Header name checked before setting JSON_CONTENT_TYPE (caller wins). */
export const CONTENT_TYPE_HEADER = 'Content-Type';

/** Verb used by useMutation when neither `method` nor a resolver is given. */
export const DEFAULT_MUTATION_METHOD: ApiHttpMethod = 'POST';
