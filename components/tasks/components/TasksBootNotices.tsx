'use client';
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { toast } from '@/components/ui/toast';

/** A boot-time configuration warning (provider not connected, no repos). */
export type TaskBootNotice = {
  id: string;
  message: string;
  href: string;
  linkLabel: string;
};

const BOOT_TOAST_TIMEOUT_MS = 8000;

/**
 * Fires the tasks page's boot warnings as toasts once per mount. Rendered by
 * the server page, which owns the boot data (providers, repos).
 */
export function TasksBootNotices({ notices }: { notices: readonly TaskBootNotice[] }) {
  const shown = useRef(false);

  useEffect(() => {
    if (shown.current || notices.length === 0) return;
    shown.current = true;
    for (const notice of notices) {
      toast.add({
        id: `tasks-boot:${notice.id}`,
        type: 'warning',
        title: notice.message,
        description: (
          <Link href={notice.href} className="underline">
            {notice.linkLabel}
          </Link>
        ),
        timeout: BOOT_TOAST_TIMEOUT_MS,
      });
    }
  }, [notices]);

  return null;
}
