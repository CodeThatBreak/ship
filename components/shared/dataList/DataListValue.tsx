import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { CodeBlockCopyButton } from '@/components/ui/code-block';
import { cn } from '@/lib/utils';
import { DATA_LIST_EMPTY_VALUE, DATA_LIST_FIELD_TYPE } from './constants';
import type { DataListField } from './types';
import { isDataListFieldEmpty } from './utils';

/**
 * The value half of one field (§2.4): renders by field `type` — plain text,
 * inline code, a link, a badge, or a caller-supplied custom node — and
 * appends the shared copy button for string-valued fields marked
 * `copyable`. Empty fields render `emptyValue` (hidden fields never
 * reach here; `DataList` filters them out).
 */
export function DataListValue({ field }: { field: DataListField }) {
  if (isDataListFieldEmpty(field)) {
    return <>{field.emptyValue ?? DATA_LIST_EMPTY_VALUE}</>;
  }

  const truncate = field.truncate ?? true;

  let content: ReactNode;
  switch (field.type) {
    case DATA_LIST_FIELD_TYPE.CODE: {
      const text = String(field.value);
      content = (
        <code
          className={cn('block min-w-0 font-mono text-foreground/90', truncate ? 'truncate' : 'break-all')}
          title={truncate ? text : undefined}
        >
          {text}
        </code>
      );
      break;
    }
    case DATA_LIST_FIELD_TYPE.LINK: {
      const text = String(field.value);
      content = (
        <a
          href={field.href ?? text}
          {...(field.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          className={cn('block min-w-0 text-info hover:underline', truncate ? 'truncate' : 'break-all')}
          title={truncate ? text : undefined}
        >
          {field.linkLabel ?? text}
        </a>
      );
      break;
    }
    case DATA_LIST_FIELD_TYPE.BADGE:
      content = (
        <Badge variant={field.badgeVariant} className={field.badgeClassName}>
          {field.value}
        </Badge>
      );
      break;
    case DATA_LIST_FIELD_TYPE.CUSTOM:
      content = field.render != null ? field.render() : (field.children ?? field.value);
      break;
    default: {
      const text = String(field.value);
      content = (
        <span
          className={cn('block min-w-0 text-foreground/90', truncate ? 'truncate' : 'break-words')}
          title={truncate ? text : undefined}
        >
          {text}
        </span>
      );
    }
  }

  if (
    !field.copyable ||
    (field.type !== DATA_LIST_FIELD_TYPE.TEXT &&
      field.type !== DATA_LIST_FIELD_TYPE.CODE &&
      field.type !== DATA_LIST_FIELD_TYPE.LINK)
  ) {
    return <>{content}</>;
  }
  const copyText =
    field.type === DATA_LIST_FIELD_TYPE.LINK ? (field.href ?? String(field.value)) : String(field.value);
  return (
    <span className="flex min-w-0 items-start gap-1">
      <span className="min-w-0 flex-1">{content}</span>
      <CodeBlockCopyButton value={copyText} aria-label={field.copyLabel ?? `Copy ${copyText}`} className="shrink-0" />
    </span>
  );
}
