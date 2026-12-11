import Link from 'next/link';
import { Fragment } from 'react';

import { cn } from '@/lib/utils';

export type SettingsBreadcrumbItem = {
  label: string;
  href: string;
};

export type SettingsBreadcrumbProps = {
  items: SettingsBreadcrumbItem[];
  className?: string;
  linkClassName?: string;
};

/** Clickable "Settings → …" path with a link on each segment. */
export function SettingsBreadcrumb({ items, className, linkClassName }: SettingsBreadcrumbProps) {
  const linkCn = cn('underline underline-offset-2 hover:opacity-90', linkClassName);

  return (
    <span className={className}>
      {items.map((item, index) => (
        <Fragment key={`${item.href}-${item.label}`}>
          {index > 0 ? <span aria-hidden="true"> → </span> : null}
          <Link href={item.href} className={linkCn}>
            {item.label}
          </Link>
        </Fragment>
      ))}
    </span>
  );
}